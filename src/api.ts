/**
 * Typed client for the authoritative game API (`server/`).
 *
 * The client is a thin, optimistic view: every mutation is sent as a validated
 * command with an `Idempotency-Key`, and the server's response is canonical.
 *
 * Enable it by either:
 *   - setting `VITE_API_URL` (e.g. `http://127.0.0.1:8787`) before `npm run dev`, or
 *   - appending `?api=http://127.0.0.1:8787` to the page URL.
 *
 * With no URL the game runs its original local-only prototype (unsecured).
 */

import type { CoreId, PlanetId, UpgradeId } from "./data";

const DEVICE_KEY = "dig-the-planet.device.v1";

/* -------------------------------------------------------------------- types */

export interface ApiErrorDetail {
  code?: string;
  message?: string;
  retryable?: boolean;
  details?: Record<string, unknown>;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    retryable = false,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.details = details;
  }
}

export interface MeView {
  accountId: string;
  balances: { dust: number; coins: number };
  energy: { current: number; max: number; regenAt: string | null };
  boostUntil: string | null;
  upgrades: Record<UpgradeId, number>;
  cores: CoreId[];
  currentPlanet: PlanetId;
  planets: Record<
    PlanetId,
    { unlocked: boolean; expedition: number; clears: number; firstClear: boolean }
  >;
  serverTime: string;
}

export interface FieldView {
  planetId: PlanetId;
  expedition: number;
  seed: string;
  radius: number;
  hardness: number;
  total: number;
  dug: string[];
  damage: Record<string, number>;
  configVersion: number;
  serverTime: string;
}

export interface DigResponse {
  ok: true;
  result: {
    tile: { x: number; y: number; dug: boolean };
    tileHp: number;
    energy: number;
    dustDelta: number;
    balance: { dust: number; coins: number };
    progress: { dug: number; total: number; complete: boolean };
    eventId: string;
  };
}

export interface ClaimResponse {
  ok: true;
  reward: { coins: number; firstClear: boolean };
  expedition: { cleared: number; next: number };
  balance: { dust: number; coins: number };
  nextHardness: number;
}

export interface UpgradeResponse {
  ok: true;
  upgrade: { id: UpgradeId; level: number };
  balance: { dust: number; coins: number };
}

export interface UnlockResponse {
  ok: true;
  planet: { id: PlanetId; unlocked: boolean };
  balance: { dust: number; coins: number };
}

export interface TravelResponse {
  ok: true;
  currentPlanet: PlanetId;
}

export interface CoreResponse {
  ok: true;
  cores: CoreId[];
  balance: { dust: number; coins: number };
}

export interface AdRewardResponse {
  ok: true;
  granted: { energyRefill: boolean; boostSeconds: number };
  energy: { current: number; max: number };
  boostUntil: string;
}

/* ------------------------------------------------------------------ helpers */

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const resolveBase = (): string => {
  if (typeof location !== "undefined") {
    const override = new URLSearchParams(location.search).get("api");
    if (override) return override.replace(/\/+$/, "");
  }
  const raw = import.meta.env.VITE_API_URL;
  return typeof raw === "string" ? raw.replace(/\/+$/, "") : "";
};

export const apiBaseUrl = resolveBase();

const uuid = (): string => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => window.setTimeout(resolve, ms));

const readDeviceId = (): string => {
  try {
    const existing = localStorage.getItem(DEVICE_KEY);
    if (existing && existing.length >= 8) return existing;
    const created = uuid();
    localStorage.setItem(DEVICE_KEY, created);
    return created;
  } catch {
    return uuid();
  }
};

export const forgetDevice = (): void => {
  try {
    localStorage.removeItem(DEVICE_KEY);
  } catch {
    /* ignore */
  }
};

const toApiError = (data: unknown, status: number): ApiError => {
  const body = isRecord(data) && isRecord(data.error)
    ? (data.error as ApiErrorDetail)
    : undefined;
  const code = typeof body?.code === "string" ? body.code : `http_${status}`;
  const message =
    typeof body?.message === "string" ? body.message : `Request failed (${status}).`;
  return new ApiError(
    status,
    code,
    message,
    body?.retryable === true,
    body?.details,
  );
};

/* ------------------------------------------------------------------- client */

export class ApiClient {
  static readonly baseUrl = resolveBase();

  static get enabled(): boolean {
    return ApiClient.baseUrl.length > 0;
  }

  private token = "";
  private accountId = "";
  private connecting: Promise<void> | null = null;

  get base(): string {
    return ApiClient.baseUrl;
  }

  get id(): string {
    return this.accountId;
  }

  /** Create or resume the device account and obtain a bearer token. */
  async connect(): Promise<void> {
    if (this.token) return;
    if (this.connecting) return this.connecting;
    this.connecting = this.doConnect().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async doConnect(): Promise<void> {
    let attempts = 0;
    for (;;) {
      try {
        const res = await fetch(`${this.base}/v1/auth/device`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deviceId: readDeviceId(),
            appVersion: "web-0.1.0",
            platform: "web",
          }),
        });
        const data = (await this.readBody(res)) as unknown;
        if (res.status === 429 && attempts < 3) {
          attempts += 1;
          await sleep(1_000 * attempts);
          continue;
        }
        if (!res.ok) throw toApiError(data, res.status);
        if (!isRecord(data) || typeof data.accessToken !== "string") {
          throw new ApiError(res.status, "bad_auth", "Malformed auth response.");
        }
        if (typeof data.accountId !== "string") {
          throw new ApiError(res.status, "bad_auth", "Malformed account response.");
        }
        this.token = data.accessToken;
        this.accountId = data.accountId;
        return;
      } catch (error) {
        if (error instanceof ApiError) throw error;
        if (attempts < 2) {
          attempts += 1;
          await sleep(300 * attempts);
          continue;
        }
        throw new ApiError(0, "network_error", "Cannot reach the game server.", true);
      }
    }
  }

  private async readBody(res: Response): Promise<unknown> {
    const text = await res.text();
    if (!text) return undefined;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }

  private async send<T>(
    path: string,
    method: "GET" | "POST",
    body?: unknown,
    key?: string,
  ): Promise<T> {
    await this.connect();
    const idempotency = method === "POST" ? (key ?? uuid()) : undefined;
    let reauthenticated = false;

    for (let attempt = 0; attempt < 4; attempt += 1) {
      let res: Response;
      try {
        const headers: Record<string, string> = {};
        if (method === "POST") headers["Content-Type"] = "application/json";
        if (this.token) headers["Authorization"] = `Bearer ${this.token}`;
        if (idempotency) headers["Idempotency-Key"] = idempotency;
        res = await fetch(`${this.base}${path}`, {
          method,
          headers,
          ...(method === "POST"
            ? { body: JSON.stringify(body ?? null) }
            : {}),
        });
      } catch {
        if (attempt < 2) {
          await sleep(300 * 2 ** attempt);
          continue;
        }
        throw new ApiError(0, "network_error", "Cannot reach the game server.", true);
      }

      const data = (await this.readBody(res)) as unknown;
      if (res.ok) return data as T;

      if (res.status === 401 && !reauthenticated) {
        reauthenticated = true;
        this.token = "";
        await this.connect();
        continue;
      }
      if (res.status === 429 && attempt < 3) {
        const retry = Number(res.headers.get("retry-after") ?? "1");
        await sleep(Math.min(5, Math.max(1, retry)) * 1_000);
        continue;
      }
      if (res.status >= 500 && attempt < 2) {
        await sleep(250 * 2 ** attempt);
        continue;
      }
      throw toApiError(data, res.status);
    }

    throw new ApiError(0, "network_error", "The game server did not respond.", true);
  }

  health(): Promise<{ ok: boolean; service: string; uptime: number }> {
    return this.send("/v1/health", "GET");
  }

  me(): Promise<MeView> {
    return this.send("/v1/me", "GET");
  }

  field(planetId: PlanetId): Promise<FieldView> {
    return this.send(`/v1/planets/${planetId}/expedition`, "GET");
  }

  dig(
    planetId: PlanetId,
    expedition: number,
    x: number,
    y: number,
    auto = false,
  ): Promise<DigResponse> {
    return this.send(`/v1/planets/${planetId}/expedition/dig`, "POST", {
      expedition,
      x,
      y,
      auto,
    });
  }

  claim(planetId: PlanetId): Promise<ClaimResponse> {
    return this.send(`/v1/planets/${planetId}/expedition/claim`, "POST");
  }

  unlockPlanet(planetId: PlanetId): Promise<UnlockResponse> {
    return this.send(`/v1/planets/${planetId}/unlock`, "POST");
  }

  travel(planetId: PlanetId): Promise<TravelResponse> {
    return this.send(`/v1/planets/${planetId}/travel`, "POST");
  }

  upgrade(upgradeId: UpgradeId, expectedLevel: number): Promise<UpgradeResponse> {
    return this.send(`/v1/upgrades/${upgradeId}/buy`, "POST", { expectedLevel });
  }

  buyCore(coreId: CoreId): Promise<CoreResponse> {
    return this.send(`/v1/cores/${coreId}/buy`, "POST");
  }

  claimAd(ssvId: string): Promise<AdRewardResponse> {
    return this.send("/v1/ads/reward/claim", "POST", { ssvId });
  }
}

/** True when the client was started against an authoritative server. */
export const serverMode = ApiClient.enabled;
