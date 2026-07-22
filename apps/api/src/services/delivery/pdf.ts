import type { Env } from "../../env";

export interface PdfArtifact {
  bytes: Uint8Array;
  contentType: "application/pdf";
}

function placeholderPdf(title: string): PdfArtifact {
  const safeTitle = title.replace(/[()\\]/g, " ").slice(0, 100);
  const body = `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R>>endobj\n4 0 obj<</Length 56>>stream\nBT /F1 16 Tf 72 720 Td (${safeTitle}) Tj ET\nendstream\nendobj\ntrailer<</Root 1 0 R>>\n%%EOF`;
  return { bytes: new TextEncoder().encode(body), contentType: "application/pdf" };
}

export async function renderPautaPdf(_env: Env, examId: string): Promise<PdfArtifact> {
  return placeholderPdf(`Official results for exam ${examId}`);
}

export async function renderCorrectedPdf(_env: Env, paperId: string): Promise<PdfArtifact> {
  return placeholderPdf(`Corrected paper ${paperId}`);
}
