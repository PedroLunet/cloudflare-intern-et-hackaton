import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const DEFAULT_STUDENT_COUNT = 500;
const MAX_STUDENT_COUNT = 500;
const BASE_TS = Date.UTC(2026, 6, 10, 9, 0, 0);

type SqlValue = string | number | null;
type SqlRow = Record<string, SqlValue>;
type ResponseStatus = "pending" | "locked" | "conflict" | "final";

type ItemSeed = {
  id: string;
  number: number;
  maxScore: number;
  rubric: string;
  anchors: { answer: string; score: number }[];
};

type ExamSeed = {
  id: string;
  slug: "mat" | "fq" | "pt";
  subject: string;
  code: string;
  phase: "first";
  examDate: string;
  graderIds: [string, string];
  items: ItemSeed[];
};

const schools = [
  { id: "school-norte", name: "Escola Secundária do Norte", region: "Norte", clusterId: "cluster-norte" },
  { id: "school-centro", name: "Escola Secundária do Centro", region: "Centro", clusterId: "cluster-centro" },
  { id: "school-lisboa", name: "Escola Secundária de Lisboa", region: "Lisboa", clusterId: "cluster-lisboa" },
  { id: "school-alentejo", name: "Escola Secundária do Alentejo", region: "Alentejo", clusterId: "cluster-sul" },
  { id: "school-algarve", name: "Escola Secundária do Algarve", region: "Algarve", clusterId: "cluster-sul" },
  { id: "school-acores", name: "Escola Secundária dos Açores", region: "Açores", clusterId: "cluster-ilhas" },
  { id: "school-madeira", name: "Escola Secundária da Madeira", region: "Madeira", clusterId: "cluster-ilhas" },
] as const;

const studentNames = [
  "Ana Silva",
  "Bruno Costa",
  "Carolina Sousa",
  "Diogo Martins",
  "Eva Rodrigues",
  "Filipe Santos",
  "Gabriela Lopes",
  "Hugo Ferreira",
  "Inês Almeida",
  "João Ribeiro",
  "Leonor Carvalho",
  "Miguel Teixeira",
] as const;

const exams: ExamSeed[] = [
  {
    id: "exam-mat-a-2026",
    slug: "mat",
    subject: "Matemática A",
    code: "635",
    phase: "first",
    examDate: "2026-06-25",
    graderIds: ["grader-mat-1", "grader-mat-2"],
    items: [
      {
        id: "item-mat-1",
        number: 1,
        maxScore: 4,
        rubric: "Resolve 3x - 5 = 7. Atribuir 1 ponto pela transposição, 2 pelo cálculo e 1 pela resposta x = 4.",
        anchors: [
          { answer: "3x = 12, logo x = 4.", score: 4 },
          { answer: "3x = 2, logo x = 2/3.", score: 1 },
        ],
      },
      {
        id: "item-mat-2",
        number: 2,
        maxScore: 6,
        rubric: "Calcula a probabilidade sem reposição. Valorizar espaço amostral, produto das probabilidades e simplificação.",
        anchors: [
          { answer: "P = (3/10) × (2/9) = 1/15.", score: 6 },
          { answer: "P = 3/10 × 3/10 = 9/100.", score: 2 },
        ],
      },
      {
        id: "item-mat-3",
        number: 3,
        maxScore: 10,
        rubric: "Determina o máximo de f(x) = -x² + 6x + 1, justificando pelo vértice ou pela derivada.",
        anchors: [
          { answer: "f'(x) = -2x + 6; f'(x) = 0 em x = 3 e f(3) = 10.", score: 10 },
          { answer: "O máximo ocorre em x = 3, sem justificação.", score: 5 },
        ],
      },
    ],
  },
  {
    id: "exam-fq-a-2026",
    slug: "fq",
    subject: "Física e Química A",
    code: "715",
    phase: "first",
    examDate: "2026-06-29",
    graderIds: ["grader-fq-1", "grader-fq-2"],
    items: [
      {
        id: "item-fq-1",
        number: 1,
        maxScore: 4,
        rubric: "Aplica a segunda lei de Newton com unidades: a = F/m = 2,5 m s⁻².",
        anchors: [
          { answer: "a = 10 N / 4,0 kg = 2,5 m s⁻².", score: 4 },
          { answer: "a = 40 m s⁻².", score: 1 },
        ],
      },
      {
        id: "item-fq-2",
        number: 2,
        maxScore: 6,
        rubric: "Determina o pH de HCl 0,010 mol dm⁻³ e explicita a dissociação completa.",
        anchors: [
          { answer: "[H₃O⁺] = 1,0 × 10⁻² mol dm⁻³; pH = 2,00.", score: 6 },
          { answer: "pH = -log(0,010), sem resultado.", score: 4 },
        ],
      },
      {
        id: "item-fq-3",
        number: 3,
        maxScore: 10,
        rubric: "Usa conservação da energia, identifica as formas de energia e apresenta o resultado com unidade.",
        anchors: [
          { answer: "mgh = 1/2 mv², logo v = √(2gh) = 6,3 m s⁻¹.", score: 10 },
          { answer: "v = gh = 19,6 m s⁻¹.", score: 2 },
        ],
      },
    ],
  },
  {
    id: "exam-portugues-2026",
    slug: "pt",
    subject: "Português",
    code: "639",
    phase: "first",
    examDate: "2026-06-17",
    graderIds: ["grader-pt-1", "grader-pt-2"],
    items: [
      {
        id: "item-pt-1",
        number: 1,
        maxScore: 4,
        rubric: "Identifica a oposição entre memória e presente e apoia a resposta numa expressão do texto.",
        anchors: [
          { answer: "O sujeito contrasta a lembrança luminosa da infância com a solidão do presente.", score: 4 },
          { answer: "O texto fala da infância.", score: 1 },
        ],
      },
      {
        id: "item-pt-2",
        number: 2,
        maxScore: 6,
        rubric: "Classifica a oração e justifica a relação sintática estabelecida pelo conector.",
        anchors: [
          { answer: "Oração subordinada adverbial concessiva, introduzida por «embora».", score: 6 },
          { answer: "Oração subordinada, sem classificação.", score: 2 },
        ],
      },
      {
        id: "item-pt-3",
        number: 3,
        maxScore: 10,
        rubric: "Texto argumentativo: tema, tese, dois argumentos, coesão e correção linguística. Não inferir qualidade a partir do OCR.",
        anchors: [
          { answer: "Defende uma tese clara, articula dois argumentos com exemplos e conclui de forma coerente.", score: 10 },
          { answer: "Apresenta opinião e um argumento, com organização irregular.", score: 5 },
        ],
      },
    ],
  },
];

const graders: SqlRow[] = [
  { id: "grader-mat-1", name: "Prof. Marta Nunes", role: "teacher", subjects: JSON.stringify(["Matemática A"]) },
  { id: "grader-mat-2", name: "Prof. Rui Melo", role: "teacher", subjects: JSON.stringify(["Matemática A"]) },
  { id: "grader-fq-1", name: "Prof. Sofia Reis", role: "teacher", subjects: JSON.stringify(["Física e Química A"]) },
  { id: "grader-fq-2", name: "Prof. Tiago Pires", role: "teacher", subjects: JSON.stringify(["Física e Química A"]) },
  { id: "grader-pt-1", name: "Prof. Beatriz Neves", role: "teacher", subjects: JSON.stringify(["Português"]) },
  { id: "grader-pt-2", name: "Prof. Luís Matos", role: "teacher", subjects: JSON.stringify(["Português"]) },
  { id: "grader-senior", name: "Prof. Helena Ramos", role: "senior", subjects: JSON.stringify(exams.map((exam) => exam.subject)) },
  { id: "grader-ministry", name: "Operador Nacional", role: "ministry", subjects: JSON.stringify([]) },
];

function configuredStudentCount(): number {
  const raw = process.env.SEED_STUDENT_COUNT ?? String(DEFAULT_STUDENT_COUNT);
  const count = Number.parseInt(raw, 10);

  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_STUDENT_COUNT) {
    throw new Error(`SEED_STUDENT_COUNT must be an integer from 1 to ${MAX_STUDENT_COUNT}`);
  }

  return count;
}

function sqlValue(value: SqlValue): string {
  if (value === null) return "NULL";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Seed contains a non-finite number");
    return String(value);
  }
  return `'${value.replaceAll("'", "''")}'`;
}

function insertStatements(table: string, rows: SqlRow[], chunkSize = 100): string[] {
  if (rows.length === 0) return [];

  const columns = Object.keys(rows[0]!);
  const quotedColumns = columns.map((column) => `\`${column}\``).join(", ");
  const statements: string[] = [];

  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    const values = rows.slice(offset, offset + chunkSize).map((row) => {
      const rowColumns = Object.keys(row);
      if (rowColumns.length !== columns.length || rowColumns.some((column, index) => column !== columns[index])) {
        throw new Error(`Inconsistent columns while seeding ${table}`);
      }
      return `(${columns.map((column) => sqlValue(row[column]!)).join(", ")})`;
    });
    statements.push(`INSERT INTO \`${table}\` (${quotedColumns}) VALUES\n${values.join(",\n")};`);
  }

  return statements;
}

function responseStatus(studentIndex: number, itemNumber: number): ResponseStatus {
  if (itemNumber !== 1) return "pending";
  if (studentIndex === 0) return "final";
  if (studentIndex === 1) return "conflict";
  if (studentIndex === 2) return "locked";
  return "pending";
}

function ocrText(exam: ExamSeed, itemNumber: number, studentIndex: number): string {
  // Two pairs are intentionally identical across regions for the optional integrity demo.
  if (exam.slug === "fq" && itemNumber === 2 && (studentIndex === 0 || studentIndex === 4)) {
    return "[OCR] O HCl é um ácido forte: [H₃O⁺] = 0,010 mol dm⁻³. pH = -log(10⁻²) = 2,00.";
  }
  if (exam.slug === "pt" && itemNumber === 3 && (studentIndex === 1 || studentIndex === 6)) {
    return "[OCR] A leitura continua essencial numa sociedade digital. Em primeiro lugar, desenvolve o pensamento crítico; além disso, permite comparar perspetivas. Por isso, escola e família devem garantir tempo diário para ler.";
  }

  const variant = studentIndex % 3;
  const transcripts: Record<ExamSeed["slug"], string[]> = {
    mat: [
      "[OCR] 3x - 5 = 7; 3x = 12; x = 4. Confirmação: 12 - 5 = 7.",
      "[OCR] Há 3 casos favoráveis em 10 e depois 2 em 9. P = 3/10 × 2/9 = 1/15.",
      "[OCR] f'(x) = -2x + 6. A derivada anula-se em x = 3; como a parábola é côncava, f(3) = 10 é máximo.",
    ],
    fq: [
      "[OCR] Pela 2.ª lei de Newton, F = ma. Assim, a = 10/4,0 = 2,5 m s⁻².",
      "[OCR] Sendo HCl forte, a concentração de H₃O⁺ é 1,0 × 10⁻² mol dm⁻³ e o pH é 2,00.",
      "[OCR] Sem atrito: mgh = 1/2 mv². v = √(2 × 9,8 × 2,0) = 6,3 m s⁻¹.",
    ],
    pt: [
      "[OCR] A memória da infância surge luminosa e contrasta com a solidão sentida no presente.",
      "[OCR] «Embora estivesse cansado» é uma oração subordinada adverbial concessiva.",
      "[OCR] A leitura ajuda a interpretar informação e a reconhecer argumentos frágeis. Também aproxima experiências diferentes. Deve, portanto, ocupar um lugar diário na escola.",
    ],
  };

  const transcript = transcripts[exam.slug][itemNumber - 1];
  if (!transcript) throw new Error(`No OCR fixture for ${exam.slug} item ${itemNumber}`);
  return `${transcript} Variante manuscrita ${variant + 1}; nota de rascunho ${studentIndex + 1}.`;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function buildSeedSql(studentCount = configuredStudentCount()): string {
  if (!Number.isSafeInteger(studentCount) || studentCount < 1 || studentCount > MAX_STUDENT_COUNT) {
    throw new Error(`studentCount must be an integer from 1 to ${MAX_STUDENT_COUNT}`);
  }

  const studentRows: SqlRow[] = [];
  const itemRows: SqlRow[] = [];
  const paperRows: SqlRow[] = [];
  const responseRows: SqlRow[] = [];
  const assignmentRows: SqlRow[] = [];
  const gradeRows: SqlRow[] = [];

  for (let studentIndex = 0; studentIndex < studentCount; studentIndex += 1) {
    const number = String(studentIndex + 1).padStart(3, "0");
    const school = schools[studentIndex % schools.length]!;
    studentRows.push({
      id: `student-${number}`,
      schoolId: school.id,
      name: studentNames[studentIndex] ?? `Estudante ${number}`,
      alias: `CAND-${number}`,
      guardianEmail: `guardian.${number}@example.test`,
      examNumber: `2026${String(studentIndex + 1).padStart(6, "0")}`,
    });
  }

  for (const exam of exams) {
    for (const item of exam.items) {
      itemRows.push({
        id: item.id,
        examId: exam.id,
        number: item.number,
        maxScore: item.maxScore,
        rubric: item.rubric,
        anchors: JSON.stringify(item.anchors),
      });
    }

    for (let studentIndex = 0; studentIndex < studentCount; studentIndex += 1) {
      const number = String(studentIndex + 1).padStart(3, "0");
      const paperId = `paper-${exam.slug}-${number}`;
      paperRows.push({
        id: paperId,
        examId: exam.id,
        studentId: `student-${number}`,
        scanKey: `scans/2026/${exam.code}/${number}/booklet.pdf`,
        status: "ready",
      });

      for (const item of exam.items) {
        const responseId = `response-${exam.slug}-${number}-${item.number}`;
        const status = responseStatus(studentIndex, item.number);
        const isIntegritySample =
          (exam.slug === "fq" && item.number === 2 && (studentIndex === 0 || studentIndex === 4)) ||
          (exam.slug === "pt" && item.number === 3 && (studentIndex === 1 || studentIndex === 6));

        responseRows.push({
          id: responseId,
          paperId,
          examId: exam.id,
          itemId: item.id,
          cropKey: `crops/2026/${exam.code}/${number}/item-${item.number}.webp`,
          ocrText: ocrText(exam, item.number, studentIndex),
          embedId: isIntegritySample ? `integrity-${responseId}` : null,
          status,
        });

        if (status === "locked") {
          assignmentRows.push({
            id: `assignment-${exam.slug}-${number}-${item.number}-1`,
            responseId,
            graderId: exam.graderIds[0],
            state: "locked",
            score: null,
            lockedAt: BASE_TS + studentIndex * 60_000,
            gradedAt: null,
          });
        }

        if (status === "final" || status === "conflict") {
          const firstScore = status === "final" ? item.maxScore * 0.75 : item.maxScore;
          const secondScore = status === "final" ? firstScore : item.maxScore * 0.25;
          for (const [passIndex, score] of [firstScore, secondScore].entries()) {
            const graderId = exam.graderIds[passIndex];
            if (!graderId) throw new Error(`No grader configured for pass ${passIndex + 1}`);
            assignmentRows.push({
              id: `assignment-${exam.slug}-${number}-${item.number}-${passIndex + 1}`,
              responseId,
              graderId,
              state: status,
              score,
              lockedAt: BASE_TS + passIndex * 120_000,
              gradedAt: BASE_TS + passIndex * 120_000 + 90_000,
            });
            gradeRows.push({
              id: `grade-${exam.slug}-${number}-${item.number}-${passIndex + 1}`,
              responseId,
              graderId,
              score,
              pass: passIndex + 1,
            });
          }
        }
      }
    }
  }

  const auditEvents = [
    { ts: BASE_TS, actor: "seed", action: "dataset.created", entityType: "system", entityId: "demo", payload: { studentCount } },
    { ts: BASE_TS + 1_000, actor: "ingestion-workflow", action: "paper.ready", entityType: "paper", entityId: "paper-mat-001", payload: { responses: 3 } },
    { ts: BASE_TS + 2_000, actor: "grader-mat-2", action: "response.finalized", entityType: "response", entityId: "response-mat-001-1", payload: { passes: 2 } },
  ];
  let prevHash = "0".repeat(64);
  const auditRows: SqlRow[] = auditEvents.map((event, index) => {
    const seq = index + 1;
    const payloadHash = sha256(JSON.stringify(event.payload));
    const thisHash = sha256(
      [seq, event.ts, event.actor, event.action, event.entityType, event.entityId, payloadHash, prevHash].join("|"),
    );
    const row: SqlRow = {
      seq,
      ts: event.ts,
      actor: event.actor,
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId,
      payloadHash,
      prevHash,
      thisHash,
    };
    prevHash = thisHash;
    return row;
  });

  const incidentRows: SqlRow[] = [
    {
      id: "incident-ingest-retry",
      ts: BASE_TS - 3_600_000,
      type: "pipeline",
      message: "A transient crop upload was retried successfully.",
      severity: "warning",
      resolved: 1,
    },
    {
      id: "incident-integrity-review",
      ts: BASE_TS + 3_600_000,
      type: "integrity",
      message: "Two cross-region response pairs were queued for human integrity review.",
      severity: "info",
      resolved: 0,
    },
  ];

  const statements = [
    "PRAGMA foreign_keys = ON;",
    "DELETE FROM `grades`;",
    "DELETE FROM `assignments`;",
    "DELETE FROM `responses`;",
    "DELETE FROM `papers`;",
    "DELETE FROM `items`;",
    "DELETE FROM `students`;",
    "DELETE FROM `exams`;",
    "DELETE FROM `graders`;",
    "DELETE FROM `schools`;",
    "DELETE FROM `audit`;",
    "DELETE FROM `incidents`;",
    "DELETE FROM `sqlite_sequence` WHERE `name` = 'audit';",
    ...insertStatements("schools", schools.map((school) => ({ ...school }))),
    ...insertStatements("graders", graders),
    ...insertStatements(
      "exams",
      exams.map(({ id, subject, code, phase, examDate }) => ({ id, subject, code, phase, examDate })),
    ),
    ...insertStatements("students", studentRows),
    ...insertStatements("items", itemRows),
    ...insertStatements("papers", paperRows),
    ...insertStatements("responses", responseRows),
    ...insertStatements("assignments", assignmentRows),
    ...insertStatements("grades", gradeRows),
    ...insertStatements("audit", auditRows),
    ...insertStatements("incidents", incidentRows),
  ];

  return [
    `-- Deterministic demo seed: ${studentCount} students, ${paperRows.length} papers, ${responseRows.length} responses.`,
    "-- Generated by db/seed.ts; all scores below are seeded human marks.",
    ...statements,
    "",
  ].join("\n");
}

const sql = buildSeedSql();
const outputFlag = process.argv.indexOf("--output");

if (outputFlag !== -1) {
  const outputPath = process.argv[outputFlag + 1];
  if (!outputPath) throw new Error("--output requires a path");
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, sql);
} else {
  process.stdout.write(sql);
}
