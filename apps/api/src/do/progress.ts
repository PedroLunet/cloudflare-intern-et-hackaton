import type { ProgressSnapshot } from "@exam/shared";
import type { Env } from "../env";

const SNAPSHOT_KEY = "snapshot";

interface ProgressDelta {
  examId: string;
  total?: number;
  graded?: number;
  conflicts?: number;
  itemId?: string;
  itemTotal?: number;
  itemGraded?: number;
}

function initialSnapshot(examId: string): ProgressSnapshot {
  return {
    examId,
    total: 0,
    graded: 0,
    conflicts: 0,
    perItem: {},
    updatedAt: Date.now(),
  };
}

function finiteDelta(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export class ProgressDO {
  constructor(
    private readonly state: DurableObjectState,
    private readonly env: Env,
  ) {}

  private async snapshot(examId: string): Promise<ProgressSnapshot> {
    return (await this.state.storage.get<ProgressSnapshot>(SNAPSHOT_KEY)) ?? initialSnapshot(examId);
  }

  private async mirrorAndBroadcast(snapshot: ProgressSnapshot): Promise<void> {
    if (this.env.CACHE) {
      await this.env.CACHE.put(`progress:${snapshot.examId}`, JSON.stringify(snapshot));
    }
    const message = JSON.stringify(snapshot);
    for (const socket of this.state.getWebSockets()) {
      try {
        socket.send(message);
      } catch {
        socket.close(1011, "broadcast failed");
      }
    }
  }

  private async applyDelta(delta: ProgressDelta): Promise<ProgressSnapshot> {
    const snapshot = await this.state.storage.transaction(async (transaction) => {
      const current =
        (await transaction.get<ProgressSnapshot>(SNAPSHOT_KEY)) ?? initialSnapshot(delta.examId);
      const item = delta.itemId
        ? current.perItem[delta.itemId] ?? { total: 0, graded: 0 }
        : undefined;
      const next: ProgressSnapshot = {
        ...current,
        examId: delta.examId || current.examId,
        total: Math.max(0, current.total + finiteDelta(delta.total)),
        graded: Math.max(0, current.graded + finiteDelta(delta.graded)),
        conflicts: Math.max(0, current.conflicts + finiteDelta(delta.conflicts)),
        perItem: {
          ...current.perItem,
          ...(delta.itemId && item
            ? {
                [delta.itemId]: {
                  total: Math.max(0, item.total + finiteDelta(delta.itemTotal)),
                  graded: Math.max(0, item.graded + finiteDelta(delta.itemGraded)),
                },
              }
            : {}),
        },
        updatedAt: Date.now(),
      };
      await transaction.put(SNAPSHOT_KEY, next);
      return next;
    });
    await this.mirrorAndBroadcast(snapshot);
    return snapshot;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const examId = url.searchParams.get("examId")?.trim() || "global";

    if (request.method === "GET" && url.pathname === "/websocket") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return Response.json({ error: "websocket upgrade required" }, { status: 426 });
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.state.acceptWebSocket(server);
      server.send(JSON.stringify(await this.snapshot(examId)));
      return new Response(null, { status: 101, webSocket: client });
    }

    if (request.method === "GET" && url.pathname === "/snapshot") {
      return Response.json(await this.snapshot(examId));
    }

    if (request.method === "PUT" && url.pathname === "/snapshot") {
      const body = (await request.json()) as ProgressSnapshot;
      if (!body || typeof body.examId !== "string") {
        return Response.json({ error: "valid snapshot required" }, { status: 400 });
      }
      const snapshot = { ...body, updatedAt: Date.now() };
      await this.state.storage.put(SNAPSHOT_KEY, snapshot);
      await this.mirrorAndBroadcast(snapshot);
      return Response.json(snapshot);
    }

    if (request.method === "POST" && url.pathname === "/delta") {
      const body = (await request.json()) as ProgressDelta;
      if (!body || typeof body.examId !== "string") {
        return Response.json({ error: "examId is required" }, { status: 400 });
      }
      return Response.json(await this.applyDelta(body));
    }

    return Response.json({ error: "not found" }, { status: 404 });
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message === "string" && message === "snapshot") {
      const snapshot = (await this.state.storage.get<ProgressSnapshot>(SNAPSHOT_KEY)) ?? initialSnapshot("global");
      socket.send(JSON.stringify(snapshot));
    }
  }

  webSocketClose(socket: WebSocket, code: number, reason: string): void {
    // The peer already initiated the close; echo it back only when the code is a
    // valid application close code. Reserved codes (e.g. 1006) throw if resent, and
    // the socket may already be tearing down during hibernation.
    try {
      if (code >= 1000 && code < 5000 && code !== 1006 && code !== 1015) {
        socket.close(code, reason);
      } else {
        socket.close();
      }
    } catch {
      // Socket was already closing/closed — nothing to do.
    }
  }
}
