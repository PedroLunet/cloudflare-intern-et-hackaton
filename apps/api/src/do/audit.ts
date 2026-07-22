import type { AuditEntry } from "@exam/shared";
import type { Env } from "../env";

export const GENESIS_HASH = "0".repeat(64);
const HEAD_KEY = "head";
const ENTRY_PREFIX = "entry:";

interface StoredAuditEntry extends AuditEntry {
  payloadHash: string;
}

interface AuditHead {
  seq: number;
  hash: string;
}

export interface AuditAppendInput {
  actor: string;
  action: string;
  entityType: string;
  entityId: string;
  payload?: unknown;
  ts?: number;
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object)
    .sort()
    .filter((key) => object[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`)
    .join(",")}}`;
}

export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function entryHash(entry: Omit<StoredAuditEntry, "thisHash">): Promise<string> {
  return sha256(
    stableJson({
      seq: entry.seq,
      ts: entry.ts,
      actor: entry.actor,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      payloadHash: entry.payloadHash,
      prevHash: entry.prevHash,
    }),
  );
}

export class AuditDO {
  constructor(
    private readonly state: DurableObjectState,
    private readonly env: Env,
  ) {}

  private async append(input: AuditAppendInput): Promise<StoredAuditEntry> {
    const payloadHash = await sha256(stableJson(input.payload ?? null));
    return this.state.storage.transaction(async (transaction) => {
      const head = (await transaction.get<AuditHead>(HEAD_KEY)) ?? { seq: 0, hash: GENESIS_HASH };
      const withoutHash: Omit<StoredAuditEntry, "thisHash"> = {
        seq: head.seq + 1,
        ts: input.ts ?? Date.now(),
        actor: input.actor,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        payloadHash,
        prevHash: head.hash,
      };
      const entry: StoredAuditEntry = {
        ...withoutHash,
        thisHash: await entryHash(withoutHash),
      };
      await transaction.put(`${ENTRY_PREFIX}${String(entry.seq).padStart(12, "0")}`, entry);
      await transaction.put(HEAD_KEY, { seq: entry.seq, hash: entry.thisHash });
      return entry;
    });
  }

  private async verify(): Promise<{ head: string; valid: boolean; count: number }> {
    const entries = await this.state.storage.list<StoredAuditEntry>({ prefix: ENTRY_PREFIX });
    let previous = GENESIS_HASH;
    let count = 0;

    for (const entry of entries.values()) {
      const { thisHash, ...withoutHash } = entry;
      const expected = await entryHash(withoutHash);
      if (entry.seq !== count + 1 || entry.prevHash !== previous || thisHash !== expected) {
        return { head: previous, valid: false, count };
      }
      previous = thisHash;
      count++;
    }

    const storedHead = (await this.state.storage.get<AuditHead>(HEAD_KEY)) ?? {
      seq: 0,
      hash: GENESIS_HASH,
    };
    return {
      head: storedHead.hash,
      valid: storedHead.seq === count && storedHead.hash === previous,
      count,
    };
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/append") {
      const body = (await request.json()) as Partial<AuditAppendInput>;
      if (
        !body ||
        typeof body.actor !== "string" ||
        typeof body.action !== "string" ||
        typeof body.entityType !== "string" ||
        typeof body.entityId !== "string"
      ) {
        return Response.json({ error: "invalid audit entry" }, { status: 400 });
      }
      return Response.json(await this.append(body as AuditAppendInput), { status: 201 });
    }

    if (request.method === "GET" && url.pathname === "/head") {
      const head = (await this.state.storage.get<AuditHead>(HEAD_KEY)) ?? {
        seq: 0,
        hash: GENESIS_HASH,
      };
      return Response.json({ head: head.hash, count: head.seq });
    }

    if (request.method === "GET" && url.pathname === "/verify") {
      return Response.json(await this.verify());
    }

    return Response.json({ error: "not found" }, { status: 404 });
  }
}
