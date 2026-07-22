import { WorkflowEntrypoint } from "cloudflare:workers";
import type { WorkflowEvent, WorkflowStep } from "cloudflare:workers";
import type { Env, IngestionParams } from "../env";
import { cropObjectKey, enhanceAndCrop, resolveCropRegion } from "../ingestion/images";
import { writeMetric } from "../observability";
import { embedAndUpsert } from "../services/integrity";
import { ocr } from "../services/ocr";

interface ItemRow {
  id: string;
  number: number;
}

interface RegionRow {
  region: string;
}

interface ProgressRow {
  itemId: string;
  total: number;
  graded: number;
  conflicts: number;
}

interface ProcessedResponse {
  id: string;
  itemId: string;
  cropKey: string;
  ocrText: string;
}

function required<T>(binding: T | undefined, name: string): T {
  if (!binding) throw new Error(`${name} binding is not provisioned`);
  return binding;
}

export class IngestionWorkflow extends WorkflowEntrypoint<Env, IngestionParams> {
  async run(event: WorkflowEvent<IngestionParams>, step: WorkflowStep) {
    const params = event.payload;

    try {
      const manifest = await step.do("validate scan and load manifest", async () => {
        const scans = required(this.env.SCANS, "SCANS");
        const db = required(this.env.DB, "DB");
        required(this.env.IMAGES, "IMAGES");
        required(this.env.AI, "AI");

        const object = await scans.head(params.scanKey);
        if (!object) throw new Error(`scan not found: ${params.scanKey}`);
        const itemsResult = await db.prepare("SELECT id, number FROM items WHERE examId = ? ORDER BY number")
          .bind(params.examId)
          .all<ItemRow>();
        const items = itemsResult.results ?? [];
        if (items.length === 0) throw new Error(`exam has no gradeable items: ${params.examId}`);

        const region = await db.prepare(
          `SELECT sch.region
           FROM papers p
           JOIN students s ON s.id = p.studentId
           JOIN schools sch ON sch.id = s.schoolId
           WHERE p.id = ? AND p.examId = ? AND p.scanKey = ?`,
        )
          .bind(params.paperId, params.examId, params.scanKey)
          .first<RegionRow>();
        if (!region) throw new Error(`paper manifest does not match ingestion request: ${params.paperId}`);

        const itemIds = new Set(items.map((item) => item.id));
        const unknownRegion = params.cropRegions?.find((crop) => !itemIds.has(crop.itemId));
        if (unknownRegion) throw new Error(`crop region references unknown item: ${unknownRegion.itemId}`);
        return { items, region: region.region, size: object.size };
      });

      await step.do("mark paper processing", async () => {
        const db = required(this.env.DB, "DB");
        await db.prepare("UPDATE papers SET status = 'processing' WHERE id = ? AND status IN ('uploaded', 'error')")
          .bind(params.paperId)
          .run();
        return { processing: true };
      });

      const responses: ProcessedResponse[] = [];
      for (const [itemIndex, item] of manifest.items.entries()) {
        const crop = await step.do(`enhance and crop item ${item.number}`, async () => {
          const scans = required(this.env.SCANS, "SCANS");
          const images = required(this.env.IMAGES, "IMAGES");
          const source = await scans.get(params.scanKey);
          if (!source) throw new Error(`scan not found: ${params.scanKey}`);

          const region = resolveCropRegion(item.id, itemIndex, manifest.items.length, params.cropRegions);
          const bytes = await enhanceAndCrop(images, await source.arrayBuffer(), region, params.rotation);
          const cropKey = cropObjectKey(params.examId, params.paperId, item.id);
          await scans.put(cropKey, bytes, {
            httpMetadata: { contentType: "image/webp" },
            customMetadata: {
              paperId: params.paperId,
              examId: params.examId,
              itemId: item.id,
              sourceKey: params.scanKey,
            },
          });
          return { cropKey, byteLength: bytes.byteLength };
        });

        const transcript = await step.do(`OCR item ${item.number}`, async () => {
          const scans = required(this.env.SCANS, "SCANS");
          const object = await scans.get(crop.cropKey);
          if (!object) throw new Error(`crop not found: ${crop.cropKey}`);
          const result = await ocr(this.env, {
            image: await object.arrayBuffer(),
            mimeType: object.httpMetadata?.contentType ?? "image/webp",
          });
          if (!result.available) throw new Error("OCR service is unavailable");
          return { text: result.text.trim() || "[No legible response detected]", model: result.model };
        });

        responses.push({
          id: `${params.paperId}:${item.id}`,
          itemId: item.id,
          cropKey: crop.cropKey,
          ocrText: transcript.text,
        });
      }

      await step.do("write response records", async () => {
        const db = required(this.env.DB, "DB");
        await db.batch(
          responses.map((response) =>
            db.prepare(
              `INSERT INTO responses (id, paperId, examId, itemId, cropKey, ocrText, status)
               VALUES (?, ?, ?, ?, ?, ?, 'pending')
               ON CONFLICT(paperId, itemId) DO UPDATE SET
                 cropKey = excluded.cropKey,
                 ocrText = excluded.ocrText
               WHERE responses.status = 'pending'`,
            ).bind(
              response.id,
              params.paperId,
              params.examId,
              response.itemId,
              response.cropKey,
              response.ocrText,
            ),
          ),
        );
        return { written: responses.length };
      });

      await step.do("index optional integrity signals", async () => {
        const db = required(this.env.DB, "DB");
        let indexed = 0;
        for (const response of responses) {
          try {
            const result = await embedAndUpsert(this.env, {
              responseId: response.id,
              text: response.ocrText,
              examId: params.examId,
              region: manifest.region,
            });
            if (result.indexed) {
              await db.prepare("UPDATE responses SET embedId = ? WHERE id = ?")
                .bind(response.id, response.id)
                .run();
              indexed++;
            }
          } catch {
            // Integrity signals are optional and never block manual grading.
          }
        }
        return { indexed };
      });

      for (const response of responses) {
        await step.do(`enqueue item ${response.itemId}`, async () => {
          const pool = this.env.GRADING_POOL.get(
            this.env.GRADING_POOL.idFromName(`${params.examId}:${response.itemId}`),
          );
          const queued = await pool.fetch("https://grading.internal/enqueue", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ responseIds: [response.id] }),
          });
          if (!queued.ok) throw new Error(`grading enqueue failed: ${queued.status}`);
          const result = (await queued.json()) as { added?: unknown; size?: unknown };
          return { added: Number(result.added ?? 0), size: Number(result.size ?? 0) };
        });
      }

      await step.do("synchronize progress", async () => {
        const db = required(this.env.DB, "DB");
        const result = await db.prepare(
          `SELECT itemId, COUNT(*) AS total,
             SUM(CASE WHEN status = 'final' THEN 1 ELSE 0 END) AS graded,
             SUM(CASE WHEN status = 'conflict' THEN 1 ELSE 0 END) AS conflicts
           FROM responses WHERE examId = ? GROUP BY itemId`,
        )
          .bind(params.examId)
          .all<ProgressRow>();
        const rows = result.results ?? [];
        const snapshot = {
          examId: params.examId,
          total: rows.reduce((sum, row) => sum + Number(row.total), 0),
          graded: rows.reduce((sum, row) => sum + Number(row.graded), 0),
          conflicts: rows.reduce((sum, row) => sum + Number(row.conflicts), 0),
          perItem: Object.fromEntries(
            rows.map((row) => [row.itemId, { total: Number(row.total), graded: Number(row.graded) }]),
          ),
          updatedAt: Date.now(),
        };
        const progress = this.env.PROGRESS.get(this.env.PROGRESS.idFromName(params.examId));
        const synced = await progress.fetch(
          `https://progress.internal/snapshot?examId=${encodeURIComponent(params.examId)}`,
          {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(snapshot),
          },
        );
        if (!synced.ok) throw new Error(`progress synchronization failed: ${synced.status}`);
        return snapshot;
      });

      await step.do("mark paper ready", async () => {
        const db = required(this.env.DB, "DB");
        await db.prepare("UPDATE papers SET status = 'ready' WHERE id = ?")
          .bind(params.paperId)
          .run();
        writeMetric(this.env, "ingest", { examId: params.examId, value: responses.length });
        return { ready: true };
      });

      return { paperId: params.paperId, responses: responses.length };
    } catch (error) {
      await step.do("mark paper error", async () => {
        if (this.env.DB) {
          await this.env.DB.prepare("UPDATE papers SET status = 'error' WHERE id = ?")
            .bind(params.paperId)
            .run();
        }
        return { error: error instanceof Error ? error.message : String(error) };
      });
      throw error;
    }
  }
}
