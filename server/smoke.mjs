/**
 * End-to-end smoke test for the authoritative server.
 *
 * Proves: auth, authoritative dig validation, idempotent replays, idempotency
 * conflicts, ad SSV replay protection, full planet excavation, claim + coin
 * award, expedition advance, and upgrade purchase with stale-level guard.
 *
 * Usage:
 *   npm run server:build
 *   npm run server:start        # in another shell
 *   npm run server:smoke
 */

const BASE = process.env.SMOKE_URL ?? "http://127.0.0.1:8787";

let passed = 0;
const failures = [];

const check = (name, condition, detail) => {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
};

const uuid = () => globalThis.crypto.randomUUID();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const api = async (path, { method = "GET", token, key, body } = {}) => {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (key) headers["Idempotency-Key"] = key;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, json };
};

const tilesFor = (radius) => {
  const cap = Math.ceil(radius);
  const tiles = [];
  for (let y = -cap; y <= cap; y += 1) {
    for (let x = -cap; x <= cap; x += 1) {
      const dist = Math.hypot(x, y);
      if (dist <= radius + 1e-9) tiles.push({ x, y, key: `${x},${y}`, dist });
    }
  }
  return tiles;
};

const isFrontier = (tile, dug, radius) => {
  if (dug.has(tile.key)) return false;
  if (tile.dist >= radius - 1.15) return true;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      if (dug.has(`${tile.x + dx},${tile.y + dy}`)) return true;
    }
  }
  return false;
};

/** POST that retries the same idempotency key on 429. */
const post = async (path, { token, key, body }) => {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const res = await api(path, { method: "POST", token, key, body });
    if (res.status !== 429) return res;
    await sleep(1_000);
  }
  return { status: 429, json: { error: { code: "rate_limited" } } };
};

const main = async () => {
  console.log(`\nSmoke testing ${BASE}\n`);

  const health = await api("/v1/health");
  check("health endpoint", health.status === 200 && health.json.ok === true);

  const deviceId = `smoke-${uuid()}`;
  const auth = await api("/v1/auth/device", {
    method: "POST",
    body: { deviceId, appVersion: "smoke", platform: "web" },
  });
  check("auth issues a token", auth.status === 200 && typeof auth.json?.accessToken === "string");
  const token = auth.json?.accessToken;
  if (!token) throw new Error("cannot continue without a token");

  const me0 = await api("/v1/me", { token });
  check("fresh account: 0 coins", me0.json?.balances?.coins === 0);
  check("fresh account: full energy", me0.json?.energy?.current === 150 && me0.json?.energy?.max === 150);

  const field0 = await api("/v1/planets/verdant/expedition", { token });
  check("field total is 89 tiles", field0.json?.total === 89 && field0.json?.dug?.length === 0);
  const radius = field0.json?.radius ?? 5.3;

  // --- authoritative dig ---
  const k1 = uuid();
  const digBody = { expedition: 1, x: 5, y: 0, nonce: 1 };
  const d1 = await post("/v1/planets/verdant/expedition/dig", { token, key: k1, body: digBody });
  check("dig a surface tile succeeds", d1.status === 200 && d1.json?.result?.tile?.dug === true);
  check("dig costs 3 energy", d1.json?.result?.energy === 147);
  check("dig awards dust", (d1.json?.result?.dustDelta ?? 0) >= 1);
  const dustAfterFirst = d1.json?.result?.balance?.dust;

  const replay = await post("/v1/planets/verdant/expedition/dig", { token, key: k1, body: digBody });
  check("idempotent replay returns same result", replay.status === 200 && replay.json?.result?.dustDelta === d1.json?.result?.dustDelta);
  const meReplay = await api("/v1/me", { token });
  check("replay did not change dust", meReplay.json?.balances?.dust === dustAfterFirst);

  const conflict = await post("/v1/planets/verdant/expedition/dig", {
    token,
    key: k1,
    body: { expedition: 1, x: 5, y: 1, nonce: 2 },
  });
  check("same key + different body => idempotency_conflict", conflict.status === 409 && conflict.json?.error?.code === "idempotency_conflict");

  const notFrontier = await post("/v1/planets/verdant/expedition/dig", {
    token,
    key: uuid(),
    body: { expedition: 1, x: 0, y: 0, nonce: 3 },
  });
  check("digging the core early => not_frontier", notFrontier.status === 422 && notFrontier.json?.error?.code === "not_frontier");

  const alreadyDug = await post("/v1/planets/verdant/expedition/dig", {
    token,
    key: uuid(),
    body: { expedition: 1, x: 5, y: 0, nonce: 4 },
  });
  check("re-digging a cleared tile => tile_already_dug", alreadyDug.status === 422 && alreadyDug.json?.error?.code === "tile_already_dug");

  // --- idle auto-drill swing (unboosted damage, same energy cost) ---
  const preAuto = await api("/v1/me", { token });
  const fieldAuto = await api("/v1/planets/verdant/expedition", { token });
  const dugAuto = new Set(fieldAuto.json?.dug ?? []);
  const autoTarget = tilesFor(radius).find(
    (tile) => tile.key !== "5,0" && isFrontier(tile, dugAuto, radius),
  );
  const autoDig = await post("/v1/planets/verdant/expedition/dig", {
    token,
    key: uuid(),
    body: { expedition: 1, x: autoTarget.x, y: autoTarget.y, auto: true },
  });
  check("auto-drill dig succeeds", autoDig.status === 200 && autoDig.json?.result?.tile?.dug === true);
  check(
    "auto-drill costs energy",
    (autoDig.json?.result?.energy ?? Infinity) <= (preAuto.json?.energy?.current ?? 0) - 2,
  );

  const unlockPoor = await post("/v1/planets/crimson/unlock", { token, key: uuid() });
  check("unlock without coins => insufficient_coins", unlockPoor.status === 422 && unlockPoor.json?.error?.code === "insufficient_coins");

  // --- verified-ad claim + replay protection ---
  const ssv = `ssv-${uuid()}`;
  const ad = await post("/v1/ads/reward/claim", { token, key: uuid(), body: { ssvId: ssv } });
  check("ad claim refills energy", ad.status === 200 && ad.json?.energy?.current === 150);
  const adReplay = await post("/v1/ads/reward/claim", { token, key: uuid(), body: { ssvId: ssv } });
  check("reused ssvId => ad_already_used", adReplay.status === 409 && adReplay.json?.error?.code === "ad_already_used");

  // --- authoritatively clear the whole planet ---
  const fieldNow = await api("/v1/planets/verdant/expedition", { token });
  const dug = new Set(fieldNow.json?.dug ?? []);
  const tiles = tilesFor(radius);
  let guard = 0;
  let ads = 0;
  let completed = false;

  while (dug.size < tiles.length && guard < 5_000) {
    guard += 1;

    const me = await api("/v1/me", { token });
    if ((me.json?.energy?.current ?? 0) < 3) {
      if (ads >= 19) break;
      const refill = await post("/v1/ads/reward/claim", { token, key: uuid(), body: { ssvId: `ssv-${uuid()}` } });
      if (refill.status !== 200) break;
      ads += 1;
      continue;
    }

    const target = tiles.find((tile) => isFrontier(tile, dug, radius));
    if (!target) break;

    const res = await post("/v1/planets/verdant/expedition/dig", {
      token,
      key: uuid(),
      body: { expedition: 1, x: target.x, y: target.y, nonce: guard },
    });
    if (res.status !== 200) {
      console.log(`  ..  dig stopped: ${res.status} ${res.json?.error?.code ?? ""}`);
      break;
    }
    if (res.json?.result?.tile?.dug) dug.add(target.key);
    if (res.json?.result?.progress?.complete) completed = true;
  }

  check("planet fully excavated", dug.size === tiles.length && completed, `${dug.size}/${tiles.length}`);

  const claimRes = await post("/v1/planets/verdant/expedition/claim", { token, key: uuid() });
  check("claim awards 1 Planet Coin", claimRes.status === 200 && claimRes.json?.reward?.coins === 1);
  check("claim advances expedition to 2", claimRes.json?.expedition?.next === 2);

  const meClaim = await api("/v1/me", { token });
  check("coins balance is 1", meClaim.json?.balances?.coins === 1);
  check("expedition persisted", meClaim.json?.planets?.verdant?.expedition === 2);
  check("field resets after claim", meClaim.json?.planets?.verdant?.clears === 1);

  const claimAgain = await post("/v1/planets/verdant/expedition/claim", { token, key: uuid() });
  check("second claim on new expedition => not_complete", claimAgain.status === 422 && claimAgain.json?.error?.code === "not_complete");

  // --- purchase + stale-level guard ---
  const upgradeRes = await post("/v1/upgrades/pickaxe/buy", {
    token,
    key: uuid(),
    body: { expectedLevel: 1 },
  });
  check("upgrade pickaxe to Lv 2", upgradeRes.status === 200 && upgradeRes.json?.upgrade?.level === 2);

  const stale = await post("/v1/upgrades/pickaxe/buy", {
    token,
    key: uuid(),
    body: { expectedLevel: 1 },
  });
  check("stale expectedLevel => level_changed", stale.status === 409 && stale.json?.error?.code === "level_changed");

  const sameTravel = await post("/v1/planets/verdant/travel", { token, key: uuid() });
  check("travel to current planet => already_there", sameTravel.status === 409 && sameTravel.json?.error?.code === "already_there");

  const lockedTravel = await post("/v1/planets/crystal/travel", { token, key: uuid() });
  check("travel to locked planet => planet_locked", lockedTravel.status === 422 && lockedTravel.json?.error?.code === "planet_locked");

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length > 0) {
    console.log(`Failures: ${failures.join(", ")}`);
    process.exit(1);
  }
};

main().catch((error) => {
  console.error("\nSmoke test crashed:", error);
  process.exit(1);
});
