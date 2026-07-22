import { WorkflowEntrypoint } from "cloudflare:workers";
import type { WorkflowEvent, WorkflowStep } from "cloudflare:workers";
import type { Env, NotifyQueueMessage, PublishParams } from "../env";
import { appendAudit, writeMetric } from "../observability";
import { renderCorrectedPdf, renderPautaPdf } from "../services/delivery";
import {
  buildPublicationRecords,
  correctedPdfKey,
  mergePublishedResult,
  reconciledStatus,
  type PublicationExam,
  type PublicationPaper,
  type ResponseScores,
} from "./publication";

const QUEUE_BATCH_SIZE = 100;
const D1_BATCH_SIZE = 100;
const PDF_BATCH_SIZE = 10;
const CACHE_BATCH_SIZE = 20;
const MAX_PUBLICATION_PAPERS = 500;
const MAX_STEP_RESULT_BYTES = 900_000;

interface ItemRow {
  id: string;
}

function required<T>(binding: T | undefined, name: string): T {
  if (!binding) throw new Error(`${name} binding is not provisioned`);
  return binding;
}

function conflictThreshold(env: Env): number {
  const threshold = Number(env.CONFLICT_THRESHOLD ?? 2);
  return Number.isFinite(threshold) && threshold >= 0 ? threshold : 2;
}

async function runD1Batches(db: D1Database, statements: D1PreparedStatement[]): Promise<void> {
  for (let offset = 0; offset < statements.length; offset += D1_BATCH_SIZE) {
    await db.batch(statements.slice(offset, offset + D1_BATCH_SIZE));
  }
}

async function publicationRevision(records: ReturnType<typeof buildPublicationRecords>["records"]): Promise<string> {
  const content = JSON.stringify(
    records.map((record) => ({
      paperId: record.paper.id,
      grades: record.result.grades,
    })),
  );
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export class PublishWorkflow extends WorkflowEntrypoint<Env, PublishParams> {
  async run(event: WorkflowEvent<PublishParams>, step: WorkflowStep) {
    const { examId } = event.payload;

    await step.do("reconcile grading pools", async () => {
      const db = required(this.env.DB, "DB");
      const result = await db.prepare("SELECT id FROM items WHERE examId = ? ORDER BY number")
        .bind(examId)
        .all<ItemRow>();
      const items = result.results ?? [];
      if (items.length === 0) throw new Error(`exam has no grading pools: ${examId}`);

      for (const item of items) {
        const pool = this.env.GRADING_POOL.get(
          this.env.GRADING_POOL.idFromName(`${examId}:${item.id}`),
        );
        const response = await pool.fetch("https://grading.internal/reconcile", { method: "POST" });
        if (!response.ok) throw new Error(`pool reconcile failed for ${item.id}: ${response.status}`);
      }

      const scoresResult = await db.prepare(
        `SELECT r.id AS responseId, r.paperId, r.itemId, r.status, i.maxScore,
           MAX(CASE WHEN g.pass = 1 THEN g.score END) AS pass1,
           MAX(CASE WHEN g.pass = 2 THEN g.score END) AS pass2,
           MAX(CASE WHEN g.pass = 3 THEN g.score END) AS pass3
         FROM responses r
         JOIN items i ON i.id = r.itemId
         LEFT JOIN grades g ON g.responseId = r.id
         WHERE r.examId = ?
         GROUP BY r.id, r.paperId, r.itemId, r.status, i.maxScore`,
      )
        .bind(examId)
        .all<ResponseScores>();
      const updates = (scoresResult.results ?? []).flatMap((scores) => {
        const status = reconciledStatus(scores, conflictThreshold(this.env));
        return status === scores.status
          ? []
          : [db.prepare("UPDATE responses SET status = ? WHERE id = ?").bind(status, scores.responseId)];
      });
      await runD1Batches(db, updates);
      return { pools: items.length, responsesUpdated: updates.length };
    });

    const publication = await step.do("compute final grades", async () => {
      const db = required(this.env.DB, "DB");
      const exam = await db.prepare("SELECT id, subject, code FROM exams WHERE id = ?")
        .bind(examId)
        .first<PublicationExam>();
      if (!exam) throw new Error(`exam not found: ${examId}`);

      const papersResult = await db.prepare(
        `SELECT p.id, p.status, p.studentId, s.name, s.alias, s.examNumber, s.guardianEmail, sch.name AS school
         FROM papers p
         JOIN students s ON s.id = p.studentId
         JOIN schools sch ON sch.id = s.schoolId
         WHERE p.examId = ?
         ORDER BY s.examNumber`,
      )
        .bind(examId)
        .all<PublicationPaper>();
      const papers = papersResult.results ?? [];
      if (papers.length === 0) throw new Error(`exam has no papers: ${examId}`);
      if (papers.length > MAX_PUBLICATION_PAPERS) {
        throw new Error(`exam has ${papers.length} papers; publication workflows support at most ${MAX_PUBLICATION_PAPERS}`);
      }
      const itemsResult = await db.prepare("SELECT id FROM items WHERE examId = ? ORDER BY number")
        .bind(examId)
        .all<ItemRow>();
      const itemIds = (itemsResult.results ?? []).map((item) => item.id);

      const responsesResult = await db.prepare(
        `SELECT r.id AS responseId, r.paperId, r.itemId, r.status, i.maxScore,
           MAX(CASE WHEN g.pass = 1 THEN g.score END) AS pass1,
           MAX(CASE WHEN g.pass = 2 THEN g.score END) AS pass2,
           MAX(CASE WHEN g.pass = 3 THEN g.score END) AS pass3
         FROM responses r
         JOIN items i ON i.id = r.itemId
         LEFT JOIN grades g ON g.responseId = r.id
         WHERE r.examId = ?
         GROUP BY r.id, r.paperId, r.itemId, r.status, i.maxScore
         ORDER BY r.paperId, i.number`,
      )
        .bind(examId)
        .all<ResponseScores>();
      const built = buildPublicationRecords(exam, itemIds, papers, responsesResult.results ?? []);
      if (built.unresolvedResponseIds.length > 0) {
        const sample = built.unresolvedResponseIds.slice(0, 5).join(", ");
        throw new Error(`exam has ${built.unresolvedResponseIds.length} unresolved responses: ${sample}`);
      }
      const revision = await publicationRevision(built.records);
      const output = { records: built.records, revision };
      const resultBytes = new TextEncoder().encode(JSON.stringify(output)).byteLength;
      if (resultBytes > MAX_STEP_RESULT_BYTES) {
        throw new Error(`publication manifest is too large for one workflow: ${resultBytes} bytes`);
      }
      return output;
    });

    await step.do("render pauta PDF", async () => {
      const pdfs = required(this.env.PDFS, "PDFS");
      const artifact = await renderPautaPdf(this.env, examId);
      const key = `published/${encodeURIComponent(examId)}/pauta.pdf`;
      await pdfs.put(key, artifact.bytes, { httpMetadata: { contentType: artifact.contentType } });
      return { key };
    });

    for (let offset = 0; offset < publication.records.length; offset += PDF_BATCH_SIZE) {
      const records = publication.records.slice(offset, offset + PDF_BATCH_SIZE);
      await step.do(`render corrected PDF batch ${offset / PDF_BATCH_SIZE + 1}`, async () => {
        const pdfs = required(this.env.PDFS, "PDFS");
        const keys: string[] = [];
        for (const record of records) {
          const artifact = await renderCorrectedPdf(this.env, record.paper.id);
          const key = correctedPdfKey(examId, record.paper.id);
          await pdfs.put(key, artifact.bytes, { httpMetadata: { contentType: artifact.contentType } });
          keys.push(key);
        }
        return { keys };
      });
    }
    const pdfCount = publication.records.length + 1;

    for (let offset = 0; offset < publication.records.length; offset += CACHE_BATCH_SIZE) {
      const records = publication.records.slice(offset, offset + CACHE_BATCH_SIZE);
      await step.do(`cache publication snapshots ${offset / CACHE_BATCH_SIZE + 1}`, async () => {
        const cache = required(this.env.CACHE, "CACHE");
        for (const record of records) {
          const key = `result:${record.paper.examNumber}`;
          const existing = await cache.get(key, "json");
          await cache.put(key, JSON.stringify(mergePublishedResult(existing, record.result)));
        }
        return { cached: records.length };
      });
    }
    await step.do("cache publication release", async () => {
      const cache = required(this.env.CACHE, "CACHE");
      const publishedAt = Date.now();
      await cache.put(
        `published:${examId}`,
        JSON.stringify({
          examId,
          revision: publication.revision,
          pdfCount,
          studentCount: publication.records.length,
          publishedAt,
        }),
      );
      return { publishedAt };
    });

    const notifications: NotifyQueueMessage[] = publication.records.map((record) => ({
      type: "notify",
      notificationId: `${examId}:${record.paper.studentId}:${publication.revision}`,
      examId,
      studentId: record.paper.studentId,
      guardianEmail: record.paper.guardianEmail,
      pdfKey: correctedPdfKey(examId, record.paper.id),
    }));
    for (let offset = 0; offset < notifications.length; offset += QUEUE_BATCH_SIZE) {
      const messages = notifications.slice(offset, offset + QUEUE_BATCH_SIZE);
      await step.do(`queue notifications ${offset / QUEUE_BATCH_SIZE + 1}`, async () => {
        const queue = required(this.env.NOTIFY_QUEUE, "NOTIFY_QUEUE");
        await queue.sendBatch(messages.map((body) => ({ body })));
        return { queued: messages.length };
      });
    }

    await step.do("audit publication", async () => {
      await appendAudit(this.env, {
        actor: "publish-workflow",
        action: "exam.published",
        entityType: "exam",
        entityId: examId,
        payload: { pdfCount, studentCount: publication.records.length },
      });
      writeMetric(this.env, "publish", { examId, value: pdfCount });
      return { audited: true };
    });

    return { ok: true, pdfCount };
  }
}
