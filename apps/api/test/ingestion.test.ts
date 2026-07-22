import { describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { acceptIngestion } from "../src/ingestion";

describe("ingestion contract", () => {
  it("accepts the scan and both required identifiers", async () => {
    const body = new FormData();
    body.set("scan", new File(["scan"], "paper.png", { type: "image/png" }));
    body.set("examId", "exam-1");
    body.set("studentId", "student-1");

    const env = {
      DB: { prepare: () => ({ bind: () => ({ run: vi.fn().mockResolvedValue({}) }) }) },
      INGESTION: {},
      INGEST_QUEUE: { send: vi.fn().mockResolvedValue(undefined) },
      SCANS: { delete: vi.fn(), put: vi.fn().mockResolvedValue(undefined) },
    } as unknown as Env;

    const result = await acceptIngestion(new Request("https://example.test/api/ingest", { method: "POST", body }), env);
    expect(result.paperId).toBeTruthy();
  });

  it("rejects requests missing identifiers", async () => {
    const body = new FormData();
    body.set("scan", new File(["scan"], "paper.pdf", { type: "application/pdf" }));

    await expect(acceptIngestion(new Request("https://example.test/api/ingest", { method: "POST", body }), {} as Env))
      .rejects.toThrow("examId");
  });
});
