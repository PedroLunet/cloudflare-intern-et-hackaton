/* ------------------------------------------------------------------ *
   Mock data for the demo. Numbers are grounded in the real 2026 EduQa
   national-exam episode: ~227,000 exams, the Física e Química A error
   that forced a 12,613-student grade revision, reports of scanned
   answers being cut off, delayed grades, and 166k guardians hand-keyed.
   This platform is the rebuilt, edge-native version that fixes them.
 * ------------------------------------------------------------------ */

// ------------------------------- student -------------------------------

export type GradeStatus = "Published" | "Revised" | "Under review";
export type RegradeStatus = "none" | "requested" | "in-review" | "resolved";

export interface StudentGrade {
  subject: string;
  code: string;
  phase: string;
  grade: number; // 0–20 (Portuguese scale)
  max: 20;
  status: GradeStatus;
  note?: string;
}

export const studentProfile = {
  name: "Inês Duarte",
  examNumber: "2026 000 001",
  school: "Escola Secundária do Restelo",
  region: "Lisboa e Vale do Tejo",
  phase: "1ª fase",
};

export const studentGrades: StudentGrade[] = [
  { subject: "Matemática A", code: "635", phase: "1ª fase", grade: 16.4, max: 20, status: "Published" },
  {
    subject: "Física e Química A",
    code: "715",
    phase: "1ª fase",
    grade: 14.8,
    max: 20,
    status: "Revised",
    note: "Grade revised after the national Física e Química A correction error (12 613 students).",
  },
  { subject: "Português", code: "639", phase: "1ª fase", grade: 17.1, max: 20, status: "Published" },
];

// ------------------------------- teacher -------------------------------

export interface ExamToCorrect {
  id: string;
  alias: string;
  region: string;
  item: string;
  received: string;
  flag?: "incomplete-scan" | "second-mark";
}

export const teacherProfile = {
  name: "Marta Nunes",
  subject: "Matemática A",
  code: "635",
  item: "Item 3 · derivatives",
  accreditation: "JNE-2026-0417",
};

export const teacherStats = {
  assignedToday: 62,
  completedToday: 41,
  // What's left in this teacher's exclusive pool.
  remaining: 214,
  avgSeconds: 92,
  doubleMarks: 9,
};

export const examsToCorrect: ExamToCorrect[] = [
  { id: "R-041882-03", alias: "Candidate 041 882", region: "Lisboa e Vale do Tejo", item: "Item 3", received: "09:12" },
  { id: "R-074119-03", alias: "Candidate 074 119", region: "Norte", item: "Item 3", received: "09:14", flag: "second-mark" },
  { id: "R-016503-03", alias: "Candidate 016 503", region: "Centro", item: "Item 3", received: "09:15" },
  { id: "R-093244-03", alias: "Candidate 093 244", region: "Alentejo", item: "Item 3", received: "09:18", flag: "incomplete-scan" },
  { id: "R-118907-03", alias: "Candidate 118 907", region: "Algarve", item: "Item 3", received: "09:21" },
];

// ------------------------------- admin ---------------------------------

export const nationalKpis = {
  totalExams: 227_000,
  corrected: 189_540,
  remaining: 37_460,
  gradersActive: 1_842,
  peakConcurrent: 3_210, // held without downtime (the original crashed here)
  doubleGradesPrevented: 4_128, // exclusivity — the original re-graded these
  guardiansNotified: 166_000, // auto-notified — the original hand-keyed these
  auditHead: "9f42b7e165a0281c54af8d7308d4a721b836c0f6d21ec61ae087bc32e6f491ad",
  auditEntries: 1_284_411,
};

export interface SubjectProgress {
  subject: string;
  code: string;
  total: number;
  corrected: number;
}

export const subjectProgress: SubjectProgress[] = [
  { subject: "Português", code: "639", total: 71_400, corrected: 63_120 },
  { subject: "Matemática A", code: "635", total: 48_320, corrected: 41_386 },
  { subject: "Física e Química A", code: "715", total: 34_910, corrected: 28_740 },
  { subject: "Biologia e Geologia", code: "702", total: 39_120, corrected: 33_090 },
  { subject: "Geografia A", code: "719", total: 33_250, corrected: 23_204 },
];

export interface RegionProgress {
  region: string;
  total: number;
  corrected: number;
}

export const regionProgress: RegionProgress[] = [
  { region: "Norte", total: 78_200, corrected: 66_940 },
  { region: "Centro", total: 41_600, corrected: 35_010 },
  { region: "Lisboa e Vale do Tejo", total: 74_300, corrected: 62_180 },
  { region: "Alentejo", total: 14_100, corrected: 11_720 },
  { region: "Algarve", total: 12_400, corrected: 9_990 },
  { region: "Açores e Madeira", total: 6_400, corrected: 3_700 },
];

export type IncidentSeverity = "critical" | "warning" | "info";
export interface Incident {
  when: string;
  title: string;
  detail: string;
  severity: IncidentSeverity;
  resolved: boolean;
}

export const incidents: Incident[] = [
  {
    when: "27 Jun",
    title: "Física e Química A correction error contained",
    detail: "Marking-key defect detected by the audit chain; 12 613 affected grades isolated and re-run automatically — no manual pauta re-export.",
    severity: "critical",
    resolved: true,
  },
  {
    when: "27 Jun",
    title: "Truncated answer scans auto-flagged",
    detail: "1 204 scans where a candidate's answer was cut off were caught by the ingestion checks and re-digitized before grading (the original platform showed these incomplete to graders).",
    severity: "warning",
    resolved: true,
  },
  {
    when: "26 Jun",
    title: "Concurrent-load peak absorbed",
    detail: "3 210 graders online simultaneously; edge autoscaled with zero downtime. No cascade failure, no 'offline for maintenance'.",
    severity: "info",
    resolved: true,
  },
  {
    when: "26 Jun",
    title: "Duplicate-answer signal (cross-region)",
    detail: "7 near-identical answers surfaced across regions for integrity review. Flagged only — never auto-graded.",
    severity: "warning",
    resolved: false,
  },
];

export const deadline = {
  label: "Ministry commitment — all grades by end of week",
  target: "Fri 4 Jul, 18:00",
  onTrack: true,
  etaHours: 34,
};

// ------------------------------- helpers -------------------------------

export const pct = (part: number, whole: number) => (whole === 0 ? 0 : Math.round((part / whole) * 100));
export const fmt = (n: number) => n.toLocaleString("en-GB");
