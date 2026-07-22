import { WorkflowEntrypoint } from "cloudflare:workers";
import type { WorkflowEvent, WorkflowStep } from "cloudflare:workers";
import type { Env, IngestionParams } from "../env";
import { writeMetric } from "../observability";
import { embedAndUpsert } from "../services/integrity";
import { ocr } from "../services/ocr";

interface ItemRow {
  id: string;
}

interface CreatedResponse {
  id: string;
  itemId: string;
}

export class IngestionWorkflow extends WorkflowEntrypoint<Env, IngestionParams> {
  async run(event: WorkflowEvent<IngestionParams>, step: WorkflowStep) {
    const params = event.payload;

    await step.do("validate scan", async () => {
      if (!this.env.SCANS) return { available: false };
      const object = await this.env.SCANS.head(params.scanKey);
      if (!object) throw new Error(`scan not found: ${params.scanKey}`);
      return { available: true, size: object.size };
    });

    const transcript = await step.do("transcribe scan", async () => {
      if (!this.env.SCANS) return { text: "", available: false };
      const object = await this.env.SCANS.get(params.scanKey);
      if (!object) throw new Error(`scan not found: ${params.scanKey}`);
      return ocr(this.env, {
        image: await object.arrayBuffer(),
        mimeType: object.httpMetadata?.contentType,
      });
    });

    const responses = await step.do("create response records", async (): Promise<CreatedResponse[]> => {
      if (!this.env.DB) return [];
      const result = await this.env.DB.prepare("SELECT id FROM items WHERE examId = ? ORDER BY number")
        .bind(params.examId)
        .all<ItemRow>();
      const rows = (result.results ?? []).map((item) => ({
        id: `${params.paperId}:${item.id}`,
        itemId: item.id,
      }));
      if (rows.length > 0) {
        await this.env.DB.batch(
          rows.map((response) =>
            this.env.DB!.prepare(
              "INSERT OR IGNORE INTO responses (id, paperId, examId, itemId, cropKey, ocrText, status) VALUES (?, ?, ?, ?, ?, ?, 'pending')",
            ).bind(
              response.id,
              params.paperId,
              params.examId,
              response.itemId,
              params.scanKey,
              transcript.text,
            ),
          ),
        );
      }
      return rows;
    });

    await step.do("index integrity signals", async () => {
      const results = [];
      for (const response of responses) {
        results.push(
          await embedAndUpsert(this.env, {
            responseId: response.id,
            text: transcript.text,
            examId: params.examId,
          }),
        );
      }
      return { indexed: results.filter((result) => result.indexed).length };
    });

    await step.do("enqueue grading", async () => {
      for (const response of responses) {
        const pool = this.env.GRADING_POOL.get(
          this.env.GRADING_POOL.idFromName(`${params.examId}:${response.itemId}`),
        );
        const queued = await pool.fetch("https://grading.internal/enqueue", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ responseIds: [response.id] }),
        });
        if (!queued.ok) throw new Error(`grading enqueue failed: ${queued.status}`);

        const progress = this.env.PROGRESS.get(this.env.PROGRESS.idFromName(params.examId));
        await progress.fetch(`https://progress.internal/delta?examId=${encodeURIComponent(params.examId)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            examId: params.examId,
            total: 1,
            itemId: response.itemId,
            itemTotal: 1,
          }),
        });
      }
      return { enqueued: responses.length };
    });

    await step.do("mark paper ready", async () => {
      if (this.env.DB) {
        await this.env.DB.prepare("UPDATE papers SET status = 'ready' WHERE id = ?")
          .bind(params.paperId)
          .run();
      }
      writeMetric(this.env, "ingest", { examId: params.examId, value: responses.length });
      return { ready: true };
    });

    return { paperId: params.paperId, responses: responses.length };
  }
}
