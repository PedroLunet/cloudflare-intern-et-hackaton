import { WorkflowEntrypoint } from "cloudflare:workers";
import type { WorkflowEvent, WorkflowStep } from "cloudflare:workers";
import type { Env, NotifyQueueMessage, PublishParams } from "../env";
import { appendAudit, writeMetric } from "../observability";
import { renderCorrectedPdf, renderPautaPdf } from "../services/delivery";

interface ItemRow {
  id: string;
}

interface PaperRow {
  id: string;
  studentId: string;
  guardianEmail?: string;
}

export class PublishWorkflow extends WorkflowEntrypoint<Env, PublishParams> {
  async run(event: WorkflowEvent<PublishParams>, step: WorkflowStep) {
    const { examId } = event.payload;

    await step.do("reconcile grading pools", async () => {
      if (!this.env.DB) return { reconciled: 0 };
      const result = await this.env.DB.prepare("SELECT id FROM items WHERE examId = ?")
        .bind(examId)
        .all<ItemRow>();
      for (const item of result.results ?? []) {
        const pool = this.env.GRADING_POOL.get(
          this.env.GRADING_POOL.idFromName(`${examId}:${item.id}`),
        );
        const response = await pool.fetch("https://grading.internal/reconcile", { method: "POST" });
        if (!response.ok) throw new Error(`pool reconcile failed: ${response.status}`);
      }
      return { reconciled: result.results?.length ?? 0 };
    });

    const papers = await step.do("load papers", async (): Promise<PaperRow[]> => {
      if (!this.env.DB) return [];
      const result = await this.env.DB.prepare(
        "SELECT p.id, p.studentId, s.guardianEmail FROM papers p JOIN students s ON s.id = p.studentId WHERE p.examId = ?",
      )
        .bind(examId)
        .all<PaperRow>();
      return result.results ?? [];
    });

    const pdfCount = await step.do("render and store PDFs", async () => {
      if (!this.env.PDFS) return 0;
      let count = 0;
      const pauta = await renderPautaPdf(this.env, examId);
      await this.env.PDFS.put(`published/${examId}/pauta.pdf`, pauta.bytes, {
        httpMetadata: { contentType: pauta.contentType },
      });
      count++;

      for (const paper of papers) {
        const corrected = await renderCorrectedPdf(this.env, paper.id);
        await this.env.PDFS.put(`published/${examId}/papers/${paper.id}.pdf`, corrected.bytes, {
          httpMetadata: { contentType: corrected.contentType },
        });
        count++;
      }
      return count;
    });

    await step.do("cache result snapshot", async () => {
      if (this.env.CACHE) {
        await this.env.CACHE.put(
          `published:${examId}`,
          JSON.stringify({ examId, pdfCount, publishedAt: Date.now() }),
        );
      }
      return { cached: Boolean(this.env.CACHE) };
    });

    await step.do("queue guardian notifications", async () => {
      if (!this.env.NOTIFY_QUEUE) return { queued: 0 };
      const messages: NotifyQueueMessage[] = papers.map((paper) => ({
        type: "notify",
        examId,
        studentId: paper.studentId,
        guardianEmail: paper.guardianEmail,
        pdfKey: `published/${examId}/papers/${paper.id}.pdf`,
      }));
      if (messages.length > 0) await this.env.NOTIFY_QUEUE.sendBatch(messages.map((body) => ({ body })));
      return { queued: messages.length };
    });

    await step.do("audit publication", async () => {
      await appendAudit(this.env, {
        actor: "publish-workflow",
        action: "exam.published",
        entityType: "exam",
        entityId: examId,
        payload: { pdfCount },
      });
      writeMetric(this.env, "publish", { examId, value: pdfCount });
      return { audited: true };
    });

    return { ok: true, pdfCount };
  }
}
