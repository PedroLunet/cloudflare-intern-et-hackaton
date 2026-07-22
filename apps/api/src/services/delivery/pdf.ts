import puppeteer from "@cloudflare/puppeteer";
import type { Env } from "../../env";

export interface PdfArtifact {
  bytes: Uint8Array;
  contentType: "application/pdf";
  /** How the bytes were produced — useful for the demo / product-wall narrative. */
  renderer: "browser-rendering" | "fallback";
}

const CONTENT_TYPE = "application/pdf" as const;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Minimal, dependency-free, well-formed single-page PDF. Used only when Browser
 * Rendering is unavailable so publish/results NEVER block the core demo.
 */
function fallbackPdf(title: string, lines: string[]): PdfArtifact {
  const escapePdf = (text: string) => text.replace(/[\\()]/g, (match) => `\\${match}`).slice(0, 110);
  const rows = [title, "", ...lines].slice(0, 45);
  const content = [
    "BT",
    "/F1 14 Tf",
    "72 740 Td",
    "18 TL",
    ...rows.map((row, index) => `${index === 0 ? "" : "T* "}(${escapePdf(row)}) Tj`),
    "ET",
  ].join("\n");
  const stream = `4 0 obj<</Length ${content.length}>>stream\n${content}\nendstream endobj\n`;
  const body =
    "%PDF-1.4\n" +
    "1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n" +
    "2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>endobj\n" +
    stream +
    "5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n" +
    "trailer<</Root 1 0 R>>\n%%EOF";
  return { bytes: new TextEncoder().encode(body), contentType: CONTENT_TYPE, renderer: "fallback" };
}

/**
 * Renders HTML to a PDF using Cloudflare Browser Rendering (headless Chromium via
 * the `BROWSER` binding). Falls back to a hand-built PDF on any failure.
 */
async function renderHtmlToPdf(
  env: Env,
  html: string,
  fallbackTitle: string,
  fallbackLines: string[],
): Promise<PdfArtifact> {
  if (!env.BROWSER) return fallbackPdf(fallbackTitle, fallbackLines);
  try {
    const browser = await puppeteer.launch(env.BROWSER as unknown as Parameters<typeof puppeteer.launch>[0]);
    try {
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: "networkidle0" });
      const pdf = await page.pdf({
        format: "A4",
        printBackground: true,
        margin: { top: "18mm", bottom: "18mm", left: "16mm", right: "16mm" },
      });
      return { bytes: new Uint8Array(pdf), contentType: CONTENT_TYPE, renderer: "browser-rendering" };
    } finally {
      await browser.close();
    }
  } catch {
    return fallbackPdf(fallbackTitle, fallbackLines);
  }
}

const PAGE_STYLE = `
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #0f172a; margin: 0; }
  header { border-bottom: 3px solid #f6821f; padding-bottom: 12px; margin-bottom: 20px; }
  .eyebrow { text-transform: uppercase; letter-spacing: 2px; font-size: 11px; color: #f6821f; font-weight: 700; }
  h1 { font-size: 22px; margin: 4px 0 2px; }
  .meta { color: #475569; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px; }
  th { text-align: left; background: #0f172a; color: #fff; padding: 8px 10px; font-weight: 600; }
  td { padding: 7px 10px; border-bottom: 1px solid #e2e8f0; }
  tr:nth-child(even) td { background: #f8fafc; }
  .score { font-weight: 700; text-align: right; }
  .rubric { color: #64748b; font-size: 11px; }
  .ocr { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 11px; white-space: pre-wrap; background: #f1f5f9; border-radius: 6px; padding: 8px; }
  footer { margin-top: 28px; font-size: 10px; color: #94a3b8; border-top: 1px solid #e2e8f0; padding-top: 8px; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 10px; font-weight: 700; }
  .final { background: #dcfce7; color: #166534; }
  .conflict { background: #fee2e2; color: #991b1b; }
  .pending { background: #e2e8f0; color: #475569; }
`;

function shell(title: string, eyebrow: string, meta: string, inner: string): string {
  const now = new Date().toISOString().slice(0, 19).replace("T", " ");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${PAGE_STYLE}</style></head><body>
    <header><div class="eyebrow">${escapeHtml(eyebrow)}</div><h1>${escapeHtml(title)}</h1><div class="meta">${meta}</div></header>
    ${inner}
    <footer>Generated on Cloudflare's edge · Browser Rendering · ${now} UTC · Tamper-evident audit chain enforced.</footer>
  </body></html>`;
}

function statusBadge(status: string): string {
  const klass = status === "final" ? "final" : status === "conflict" ? "conflict" : "pending";
  return `<span class="badge ${klass}">${escapeHtml(status)}</span>`;
}

interface ExamRow {
  subject: string;
  code: string;
  phase: string;
  examDate: string;
}
interface PautaRow {
  examNumber: string;
  alias: string;
  school: string;
  region: string;
  total: number | null;
  items: number;
  finals: number;
}

export async function renderPautaPdf(env: Env, examId: string): Promise<PdfArtifact> {
  const fallbackTitle = `Official pauta — exam ${examId}`;
  if (!env.DB) return renderHtmlToPdf(env, shell(fallbackTitle, "Pauta oficial", examId, "<p>Database not provisioned.</p>"), fallbackTitle, [examId]);

  const exam = await env.DB.prepare("SELECT subject, code, phase, examDate FROM exams WHERE id = ?")
    .bind(examId)
    .first<ExamRow>();
  const rows = await env.DB.prepare(
    `WITH response_scores AS (
       SELECT responseId,
         COALESCE(
           MAX(CASE WHEN pass = 3 THEN score END),
           CASE WHEN COUNT(CASE WHEN pass IN (1, 2) THEN 1 END) = 2
             THEN AVG(CASE WHEN pass IN (1, 2) THEN score END) END
         ) AS score
       FROM grades GROUP BY responseId
     )
     SELECT s.examNumber, s.alias, sch.name AS school, sch.region,
        SUM(CASE WHEN r.status = 'final' THEN COALESCE(rs.score, 0) ELSE 0 END) AS total,
        COUNT(r.id) AS items,
        SUM(CASE WHEN r.status = 'final' THEN 1 ELSE 0 END) AS finals
     FROM papers p
     JOIN students s ON s.id = p.studentId
     JOIN schools sch ON sch.id = s.schoolId
     JOIN responses r ON r.paperId = p.id
     LEFT JOIN response_scores rs ON rs.responseId = r.id
     WHERE p.examId = ?
     GROUP BY p.id
     ORDER BY s.examNumber`,
  )
    .bind(examId)
    .all<PautaRow>();

  const students = rows.results ?? [];
  const meta = exam
    ? `${escapeHtml(exam.subject)} · code ${escapeHtml(exam.code)} · ${escapeHtml(exam.phase)} phase · ${escapeHtml(exam.examDate)} · ${students.length} students`
    : `${escapeHtml(examId)} · ${students.length} students`;

  const tableRows = students
    .map(
      (row) => `<tr>
        <td>${escapeHtml(row.examNumber)}</td>
        <td>${escapeHtml(row.alias)}</td>
        <td>${escapeHtml(row.school)}</td>
        <td>${escapeHtml(row.region)}</td>
        <td>${row.finals}/${row.items}</td>
        <td class="score">${row.total === null ? "—" : Number(row.total).toFixed(1)}</td>
      </tr>`,
    )
    .join("");
  const inner = `<table>
      <thead><tr><th>Exam nº</th><th>Alias</th><th>School</th><th>Region</th><th>Graded</th><th>Total</th></tr></thead>
      <tbody>${tableRows || '<tr><td colspan="6">No graded responses yet.</td></tr>'}</tbody>
    </table>`;

  const html = shell(`${exam?.subject ?? "Exam"} — Official Pauta`, "Pauta oficial", meta, inner);
  const lines = students.map((r) => `${r.examNumber}  ${r.alias}  ${r.region}  ${r.total === null ? "-" : Number(r.total).toFixed(1)}`);
  return renderHtmlToPdf(env, html, fallbackTitle, lines);
}

interface CorrectedHeaderRow {
  subject: string;
  code: string;
  examNumber: string;
  alias: string;
  region: string;
  school: string;
}
interface CorrectedItemRow {
  number: number;
  maxScore: number;
  rubric: string;
  ocrText: string;
  status: string;
  score: number | null;
}

export async function renderCorrectedPdf(env: Env, paperId: string): Promise<PdfArtifact> {
  const fallbackTitle = `Corrected exam — paper ${paperId}`;
  if (!env.DB) return renderHtmlToPdf(env, shell(fallbackTitle, "Corrected exam", paperId, "<p>Database not provisioned.</p>"), fallbackTitle, [paperId]);

  const header = await env.DB.prepare(
    `SELECT e.subject, e.code, s.examNumber, s.alias, sch.region, sch.name AS school
     FROM papers p
     JOIN exams e ON e.id = p.examId
     JOIN students s ON s.id = p.studentId
     JOIN schools sch ON sch.id = s.schoolId
     WHERE p.id = ?`,
  )
    .bind(paperId)
    .first<CorrectedHeaderRow>();
  const items = await env.DB.prepare(
    `WITH response_scores AS (
       SELECT responseId,
         COALESCE(
           MAX(CASE WHEN pass = 3 THEN score END),
           CASE WHEN COUNT(CASE WHEN pass IN (1, 2) THEN 1 END) = 2
             THEN AVG(CASE WHEN pass IN (1, 2) THEN score END) END
         ) AS score
       FROM grades GROUP BY responseId
     )
     SELECT i.number, i.maxScore, i.rubric, r.ocrText, r.status, rs.score
     FROM responses r
     JOIN items i ON i.id = r.itemId
     LEFT JOIN response_scores rs ON rs.responseId = r.id
     WHERE r.paperId = ?
     ORDER BY i.number`,
  )
    .bind(paperId)
    .all<CorrectedItemRow>();

  const rows = items.results ?? [];
  const total = rows.reduce((sum, row) => sum + (row.score ?? 0), 0);
  const max = rows.reduce((sum, row) => sum + row.maxScore, 0);
  const meta = header
    ? `${escapeHtml(header.subject)} · exam nº ${escapeHtml(header.examNumber)} · ${escapeHtml(header.alias)} · ${escapeHtml(header.region)} · <strong>${total.toFixed(1)} / ${max.toFixed(1)}</strong>`
    : `${escapeHtml(paperId)}`;

  const itemsHtml = rows
    .map(
      (row) => `<tr>
        <td>${row.number}</td>
        <td>${statusBadge(row.status)}<div class="rubric">${escapeHtml(row.rubric)}</div><div class="ocr">${escapeHtml(row.ocrText || "(no transcript)")}</div></td>
        <td class="score">${row.score === null ? "—" : Number(row.score).toFixed(1)} / ${Number(row.maxScore).toFixed(1)}</td>
      </tr>`,
    )
    .join("");
  const inner = `<table>
      <thead><tr><th>Item</th><th>Transcript &amp; rubric (human-graded)</th><th>Score</th></tr></thead>
      <tbody>${itemsHtml || '<tr><td colspan="3">No responses recorded.</td></tr>'}</tbody>
    </table>`;

  const html = shell(`${header?.subject ?? "Exam"} — Corrected Paper`, "Corrected exam", meta, inner);
  const lines = [
    `Total: ${total.toFixed(1)} / ${max.toFixed(1)}`,
    "",
    ...rows.map((r) => `Item ${r.number}: ${r.score === null ? "-" : Number(r.score).toFixed(1)}/${Number(r.maxScore).toFixed(1)} (${r.status})`),
  ];
  return renderHtmlToPdf(env, html, fallbackTitle, lines);
}
