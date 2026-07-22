import type { Env } from "../../env";

export interface PdfArtifact {
  bytes: Uint8Array;
  contentType: "application/pdf";
}

interface CorrectedResponseRow {
  subject: string;
  code: string;
  studentName: string;
  studentAlias: string;
  school: string;
  itemNumber: number;
  maxScore: number;
  cropKey: string | null;
  ocrText: string;
  status: string;
  score: number | null;
}

interface ResultsRow {
  examNumber: string;
  studentName: string;
  school: string;
  score: number;
  maxScore: number;
}

function escapeHtml(value: unknown): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

async function renderHtmlPdf(env: Env, html: string): Promise<PdfArtifact> {
  if (!env.BROWSER) throw new Error("Browser Run is not provisioned");
  const response = await env.BROWSER.quickAction("pdf", {
    html,
    pdfOptions: {
      format: "a4",
      margin: { top: "18mm", right: "16mm", bottom: "18mm", left: "16mm" },
      printBackground: true,
    },
  });
  if (!response.ok) throw new Error(`Browser Run PDF failed (${response.status})`);
  return { bytes: new Uint8Array(await response.arrayBuffer()), contentType: "application/pdf" };
}

const documentStyles = `
  @page { size: A4; }
  * { box-sizing: border-box; }
  body { margin: 0; color: #202522; font: 12px/1.55 Arial, sans-serif; }
  header { display: flex; justify-content: space-between; gap: 24px; padding-bottom: 18px; border-bottom: 1px solid #cfd2cd; }
  h1 { margin: 4px 0; font-size: 24px; }
  h2 { margin: 0 0 10px; font-size: 16px; }
  p { margin: 4px 0; }
  .muted { color: #69716c; }
  .item { break-inside: avoid; margin-top: 22px; padding-top: 18px; border-top: 1px solid #dfe1dc; }
  .item-head { display: flex; justify-content: space-between; gap: 20px; }
  .scan { display: block; width: 100%; max-height: 470px; object-fit: contain; margin: 14px 0; border: 1px solid #d6d8d4; }
  .scan-missing, .transcript { margin-top: 12px; padding: 12px; background: #f0f1ed; }
  .score { font-size: 17px; font-weight: 700; }
  table { width: 100%; margin-top: 18px; border-collapse: collapse; }
  th, td { padding: 9px; border-bottom: 1px solid #dfe1dc; text-align: left; }
  th { color: #69716c; font-size: 10px; text-transform: uppercase; }
`;

export async function renderPautaPdf(env: Env, examId: string): Promise<PdfArtifact> {
  if (!env.DB) throw new Error("D1 is not provisioned");
  const exam = await env.DB.prepare("SELECT subject, code, phase, examDate FROM exams WHERE id = ?")
    .bind(examId)
    .first<{ subject: string; code: string; phase: string; examDate: string }>();
  if (!exam) throw new Error("exam not found");
  const rows = await env.DB.prepare(
    `WITH response_scores AS (SELECT responseId, AVG(score) AS score FROM grades GROUP BY responseId)
     SELECT s.examNumber, s.name AS studentName, sch.name AS school,
       SUM(CASE WHEN r.status = 'final' THEN COALESCE(rs.score, 0) ELSE 0 END) AS score,
       SUM(i.maxScore) AS maxScore
     FROM papers p
     JOIN students s ON s.id = p.studentId
     JOIN schools sch ON sch.id = s.schoolId
     JOIN responses r ON r.paperId = p.id
     JOIN items i ON i.id = r.itemId
     LEFT JOIN response_scores rs ON rs.responseId = r.id
     WHERE p.examId = ?
     GROUP BY p.id, s.examNumber, s.name, sch.name
     ORDER BY s.examNumber`,
  ).bind(examId).all<ResultsRow>();
  const tableRows = (rows.results ?? []).map((row) => `
    <tr><td>${escapeHtml(row.examNumber)}</td><td>${escapeHtml(row.studentName)}</td><td>${escapeHtml(row.school)}</td><td>${Number(row.score).toFixed(1)} / ${Number(row.maxScore)}</td></tr>
  `).join("");
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${documentStyles}</style></head><body>
    <header><div><p class="muted">National Examinations Service</p><h1>${escapeHtml(exam.subject)}</h1><p>Code ${escapeHtml(exam.code)} · ${escapeHtml(exam.phase)} phase</p></div><p class="muted">${escapeHtml(exam.examDate)}</p></header>
    <table><thead><tr><th>Examination number</th><th>Candidate</th><th>School</th><th>Final mark</th></tr></thead><tbody>${tableRows}</tbody></table>
  </body></html>`;
  return renderHtmlPdf(env, html);
}

export async function renderCorrectedPdf(env: Env, paperId: string): Promise<PdfArtifact> {
  if (!env.DB) throw new Error("D1 is not provisioned");
  const result = await env.DB.prepare(
    `SELECT e.subject, e.code, s.name AS studentName, s.alias AS studentAlias, sch.name AS school,
       i.number AS itemNumber, i.maxScore, r.cropKey, r.ocrText, r.status, AVG(g.score) AS score
     FROM papers p
     JOIN exams e ON e.id = p.examId
     JOIN students s ON s.id = p.studentId
     JOIN schools sch ON sch.id = s.schoolId
     JOIN responses r ON r.paperId = p.id
     JOIN items i ON i.id = r.itemId
     LEFT JOIN grades g ON g.responseId = r.id
     WHERE p.id = ?
     GROUP BY r.id, e.subject, e.code, s.name, s.alias, sch.name, i.number, i.maxScore, r.cropKey, r.ocrText, r.status
     ORDER BY i.number`,
  ).bind(paperId).all<CorrectedResponseRow>();
  const rows = result.results ?? [];
  const first = rows[0];
  if (!first) throw new Error("paper not found");

  const items = await Promise.all(rows.map(async (row) => {
    let scan = '<div class="scan-missing">The original scan remains archived in secure storage.</div>';
    if (row.cropKey && env.SCANS) {
      const object = await env.SCANS.get(row.cropKey);
      const contentType = object?.httpMetadata?.contentType;
      if (object && contentType?.startsWith("image/")) {
        scan = `<img class="scan" alt="Scanned response for item ${row.itemNumber}" src="data:${escapeHtml(contentType)};base64,${toBase64(await object.arrayBuffer())}">`;
      }
    }
    const score = row.score === null ? "Pending" : `${Number(row.score).toFixed(1)} / ${Number(row.maxScore)}`;
    return `<section class="item"><div class="item-head"><h2>Item ${row.itemNumber}</h2><span class="score">${escapeHtml(score)}</span></div>${scan}<div class="transcript"><strong>OCR reading aid</strong><p>${escapeHtml(row.ocrText)}</p></div><p class="muted">Status: ${escapeHtml(row.status)}</p></section>`;
  }));
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${documentStyles}</style></head><body>
    <header><div><p class="muted">Corrected examination booklet</p><h1>${escapeHtml(first.subject)}</h1><p>Code ${escapeHtml(first.code)} · ${escapeHtml(first.studentAlias)}</p></div><div><p>${escapeHtml(first.studentName)}</p><p class="muted">${escapeHtml(first.school)}</p></div></header>
    ${items.join("")}
  </body></html>`;
  return renderHtmlPdf(env, html);
}
