/**
 * Authoritative game server.
 *
 * Responsibilities:
 *  - device accounts + HMAC bearer tokens
 *  - idempotent, validated commands (the client is never trusted)
 *  - a ledger for every currency change
 *  - rate limiting and a daily ad-reward cap
 *
 * Run: `npm run server:build && npm run server:start`
 */

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import {
  ApiError,
  bearer,
  dayKey,
  readJson,
  sendError,
  sendJson,
  sha256,
  signToken,
  verifyToken,
} from "./http";
import { Store } from "./store";
import type { AccountRecord } from "./store";
import {
  AD_DAILY_CAP,
  claim,
  claimAd,
  configView,
  core,
  dig,
  requirePlanet,
  travel,
  unlock,
  upgrade,
  viewField,
  viewState,
} from "./game";
import type { CoreId, UpgradeId } from "../src/data";

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? "127.0.0.1";
const CORS_ORIGIN = process.env.CORS_ORIGIN ?? "*";
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const store = Store.open(process.env.DTP_DB);

/* -------------------------------------------------------------- utilities */

const buckets = new Map<string, { count: number; reset: number }>();
const rate = (key: string, limit: number, windowMs = 1_000): void => {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket || now >= bucket.reset) {
    bucket = { count: 0, reset: now + windowMs };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    throw new ApiError(429, "rate_limited", "Too many requests. Slow down.", true);
  }
};

const authenticate = (req: IncomingMessage): AccountRecord => {
  const token = bearer(req);
  if (!token) throw new ApiError(401, "unauthenticated", "Missing bearer token.");
  const payload = verifyToken(store.secret, token);
  if (!payload) throw new ApiError(401, "unauthenticated", "Invalid or expired token.");
  const account = store.account(payload.sub);
  if (!account) throw new ApiError(401, "unauthenticated", "Unknown account.");
  return account;
};

const idempotencyKey = (req: IncomingMessage): string => {
  const header = req.headers["idempotency-key"];
  const value = Array.isArray(header) ? header[0] : header;
  if (!value || value.length < 8 || value.length > 128) {
    throw new ApiError(400, "idempotency_required", "Idempotency-Key header is required.");
  }
  return value;
};

interface Outcome {
  body: unknown;
  ledgerDust?: number;
  ledgerCoins?: number;
  ref?: string;
}

/** Run a validated, idempotent mutation and write ledger + response. */
const mutate = async (
  req: IncomingMessage,
  res: ServerResponse,
  reason: string,
  run: (account: AccountRecord, body: unknown, now: number) => Outcome,
): Promise<void> => {
  const account = authenticate(req);
  rate(`acc:${account.id}`, 120);
  const key = idempotencyKey(req);
  const body = await readJson(req);
  const storeKey = `${account.id}:${key}`;
  const hash = sha256(JSON.stringify(body ?? null));

  const existing = store.idempotency(storeKey);
  if (existing) {
    if (existing.hash !== hash) {
      throw new ApiError(409, "idempotency_conflict", "Idempotency-Key reused with a different body.");
    }
    sendJson(res, existing.status, existing.response);
    return;
  }

  const now = Date.now();
  const outcome = run(account, body, now);

  if (outcome.ledgerDust) {
    store.pushLedger({
      id: `led_${randomUUID()}`,
      accountId: account.id,
      currency: "dust",
      delta: outcome.ledgerDust,
      reason,
      ref: outcome.ref ?? key,
      at: now,
    });
  }
  if (outcome.ledgerCoins) {
    store.pushLedger({
      id: `led_${randomUUID()}`,
      accountId: account.id,
      currency: "coins",
      delta: outcome.ledgerCoins,
      reason,
      ref: outcome.ref ?? key,
      at: now,
    });
  }

  store.remember(storeKey, {
    accountId: account.id,
    hash,
    status: 200,
    response: outcome.body,
    at: now,
  });
  await store.flush();
  sendJson(res, 200, outcome.body);
};

/* ------------------------------------------------------------------ routes */

const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  const method = req.method ?? "GET";
  const url = new URL(req.url ?? "/", "http://localhost");
  const parts = url.pathname.replace(/\/+$/, "").split("/").filter(Boolean);

  const is = (value: string, index: number): boolean => parts[index] === value;

  // Health (unauthenticated).
  if (method === "GET" && is("v1", 0) && is("health", 1)) {
    sendJson(res, 200, { ok: true, service: "dig-the-planet-api", uptime: process.uptime() });
    return;
  }

  // Create/resume a device account.
  if (method === "POST" && is("v1", 0) && is("auth", 1) && is("device", 2)) {
    rate(`ip:${req.socket.remoteAddress ?? "?"}`, 20, 60_000);
    const body = await readJson(req);
    const deviceId =
      typeof body === "object" && body !== null
        ? (body as Record<string, unknown>).deviceId
        : undefined;
    if (typeof deviceId !== "string" || deviceId.length < 8 || deviceId.length > 128) {
      throw new ApiError(400, "invalid_request", "deviceId is required.");
    }
    let account = store.accountForDevice(deviceId);
    const isNew = !account;
    if (!account) account = store.createAccount(deviceId);
    const token = signToken(store.secret, {
      sub: account.id,
      exp: Date.now() + TOKEN_TTL_MS,
    });
    await store.flush();
    sendJson(res, 200, {
      accountId: account.id,
      accessToken: token,
      expiresIn: Math.floor(TOKEN_TTL_MS / 1000),
      refreshToken: token,
      isNew,
    });
    return;
  }

  // Public signed-ish config.
  if (method === "GET" && is("v1", 0) && is("config", 1)) {
    sendJson(res, 200, { ...configView(), signature: "dev-unsigned" });
    return;
  }

  // Ad-network SSV webhook (dev stub — production verifies the signature).
  if (method === "POST" && is("v1", 0) && is("webhooks", 1) && is("ad-ssv", 2)) {
    await readJson(req);
    sendJson(res, 200, { ok: true, verified: false, note: "Dev stub: verify ECDSA signature in production." });
    return;
  }

  // Player state.
  if (method === "GET" && is("v1", 0) && is("me", 1)) {
    const account = authenticate(req);
    rate(`acc:${account.id}`, 120);
    const now = Date.now();
    const body = viewState(account, now);
    await store.flush();
    sendJson(res, 200, body);
    return;
  }

  // GET /v1/planets/:id/expedition
  if (
    method === "GET" &&
    is("v1", 0) &&
    is("planets", 1) &&
    parts[3] === "expedition" &&
    parts.length === 4
  ) {
    const account = authenticate(req);
    rate(`acc:${account.id}`, 120);
    const planetId = requirePlanet(parts[2]);
    sendJson(res, 200, viewField(account, planetId, Date.now()));
    return;
  }

  // POST /v1/planets/:id/expedition/dig
  if (
    method === "POST" &&
    is("v1", 0) &&
    is("planets", 1) &&
    parts[3] === "expedition" &&
    parts[4] === "dig" &&
    parts.length === 5
  ) {
    const planetId = requirePlanet(parts[2]);
    await mutate(req, res, "dig", (account, body, now) => {
      // Digs are the hot path: manual tapping plus idle auto-drill bursts.
      // Value is already bounded by the per-dig energy cost, so the limit only
      // guards against request floods.
      rate(`dig:${account.id}`, 60);
      return dig(account, planetId, body, now);
    });
    return;
  }

  // POST /v1/planets/:id/expedition/claim
  if (
    method === "POST" &&
    is("v1", 0) &&
    is("planets", 1) &&
    parts[3] === "expedition" &&
    parts[4] === "claim" &&
    parts.length === 5
  ) {
    const planetId = requirePlanet(parts[2]);
    await mutate(req, res, "claim", (account, _body, now) => claim(account, planetId, now));
    return;
  }

  // POST /v1/planets/:id/unlock
  if (
    method === "POST" &&
    is("v1", 0) &&
    is("planets", 1) &&
    parts[3] === "unlock" &&
    parts.length === 4
  ) {
    const planetId = requirePlanet(parts[2]);
    await mutate(req, res, "unlock", (account, _body, now) => unlock(account, planetId, now));
    return;
  }

  // POST /v1/planets/:id/travel
  if (
    method === "POST" &&
    is("v1", 0) &&
    is("planets", 1) &&
    parts[3] === "travel" &&
    parts.length === 4
  ) {
    const planetId = requirePlanet(parts[2]);
    await mutate(req, res, "travel", (account, _body, now) => travel(account, planetId, now));
    return;
  }

  // POST /v1/upgrades/:id/buy
  if (
    method === "POST" &&
    is("v1", 0) &&
    is("upgrades", 1) &&
    parts[3] === "buy" &&
    parts.length === 4
  ) {
    const upgradeId = parts[2] as UpgradeId;
    await mutate(req, res, "upgrade", (account, body, now) =>
      upgrade(account, upgradeId, body, now),
    );
    return;
  }

  // POST /v1/cores/:id/buy
  if (
    method === "POST" &&
    is("v1", 0) &&
    is("cores", 1) &&
    parts[3] === "buy" &&
    parts.length === 4
  ) {
    const coreId = parts[2] as CoreId;
    await mutate(req, res, "core", (account, _body, now) => core(account, coreId, now));
    return;
  }

  // POST /v1/ads/reward/claim
  if (
    method === "POST" &&
    is("v1", 0) &&
    is("ads", 1) &&
    is("reward", 2) &&
    is("claim", 3)
  ) {
    const now = Date.now();
    await mutate(req, res, "ad", (account, body, _now) => claimAd(account, body, now, dayKey(now)));
    return;
  }

  throw new ApiError(404, "not_found", "No such endpoint.");
};

/* -------------------------------------------------------------------- boot */

const server = createServer((req, res) => {
  // CORS for the local web client.
  res.setHeader("Access-Control-Allow-Origin", CORS_ORIGIN);
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type,Authorization,Idempotency-Key",
  );
  res.setHeader("Access-Control-Max-Age", "600");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  void handle(req, res).catch((error: unknown) => sendError(res, error));
});

server.listen(PORT, HOST, () => {
  // eslint-disable-next-line no-console
  console.log(`Dig the Planet API listening on http://${HOST}:${PORT} (cap ${AD_DAILY_CAP} ads/day)`);
});

const shutdown = (): void => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3_000).unref();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
