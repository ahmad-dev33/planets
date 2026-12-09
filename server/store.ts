/**
 * Persistence for the authoritative server.
 *
 * Local dev uses a single JSON document with atomic writes (temp file + rename).
 * Production swaps this module for PostgreSQL using `server/schema.sql`; the rest
 * of the server only depends on the `Store` interface below.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { createDefaultState, type GameState } from "../src/state";
import type { PlanetId } from "../src/data";

export interface LedgerEntry {
  id: string;
  accountId: string;
  currency: "dust" | "coins";
  delta: number;
  reason: string;
  ref: string;
  at: number;
}

export interface AccountRecord {
  id: string;
  deviceId: string;
  createdAt: number;
  /** The authoritative game state — same shape the client uses. */
  state: GameState;
  /** Accumulated damage per undug tile, per planet (so tile HP survives requests). */
  damage: Record<PlanetId, Record<string, number>>;
  adDay: string;
  adCount: number;
  adSsv: string[];
}

interface IdempotencyRecord {
  accountId: string;
  hash: string;
  status: number;
  response: unknown;
  at: number;
}

export interface Database {
  secret: string;
  accounts: Record<string, AccountRecord>;
  devices: Record<string, string>;
  idempotency: Record<string, IdempotencyRecord>;
  ledger: LedgerEntry[];
}

export const freshDamage = (): Record<PlanetId, Record<string, number>> => ({
  verdant: {},
  crimson: {},
  crystal: {},
});

export const createAccount = (deviceId: string, now = Date.now()): AccountRecord => ({
  id: `acc_${randomBytes(9).toString("hex")}`,
  deviceId,
  createdAt: now,
  state: createDefaultState(now),
  damage: freshDamage(),
  adDay: "",
  adCount: 0,
  adSsv: [],
});

const emptyDb = (): Database => ({
  secret: randomBytes(32).toString("hex"),
  accounts: {},
  devices: {},
  idempotency: {},
  ledger: [],
});

export class Store {
  private db: Database;
  private queue: Promise<void> = Promise.resolve();

  private constructor(
    private readonly file: string,
    db: Database,
  ) {
    this.db = db;
  }

  static open(file = resolve(process.cwd(), "server", ".data", "db.json")): Store {
    mkdirSync(dirname(file), { recursive: true });
    let db: Database;
    if (existsSync(file)) {
      try {
        db = JSON.parse(readFileSync(file, "utf8")) as Database;
        db.accounts ??= {};
        db.devices ??= {};
        db.idempotency ??= {};
        db.ledger ??= [];
        db.secret ??= randomBytes(32).toString("hex");
      } catch {
        db = emptyDb();
      }
    } else {
      db = emptyDb();
    }
    const store = new Store(file, db);
    store.flush();
    return store;
  }

  get secret(): string {
    return this.db.secret;
  }

  account(id: string): AccountRecord | undefined {
    return this.db.accounts[id];
  }

  accountForDevice(deviceId: string): AccountRecord | undefined {
    const id = this.db.devices[deviceId];
    return id ? this.db.accounts[id] : undefined;
  }

  createAccount(deviceId: string, now = Date.now()): AccountRecord {
    const account = createAccount(deviceId, now);
    this.db.accounts[account.id] = account;
    this.db.devices[deviceId] = account.id;
    return account;
  }

  idempotency(key: string): IdempotencyRecord | undefined {
    return this.db.idempotency[key];
  }

  remember(key: string, record: IdempotencyRecord): void {
    this.db.idempotency[key] = record;
  }

  pushLedger(entry: LedgerEntry): void {
    this.db.ledger.push(entry);
    // Keep the local file bounded; production writes every row to Postgres.
    if (this.db.ledger.length > 5_000) {
      this.db.ledger.splice(0, this.db.ledger.length - 5_000);
    }
  }

  ledgerFor(accountId: string): LedgerEntry[] {
    return this.db.ledger.filter((entry) => entry.accountId === accountId);
  }

  /** Persist atomically. Serialized so concurrent requests cannot interleave. */
  async flush(): Promise<void> {
    this.queue = this.queue.then(() => {
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify(this.db, null, 2), "utf8");
      renameSync(tmp, this.file);
    });
    return this.queue;
  }
}
