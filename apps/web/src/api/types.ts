export interface AuditVerification {
  head: string;
  valid: boolean;
  count: number;
}

export interface ResultGrade {
  subject: string;
  code: string;
  grade: number;
  max: number;
  status: string;
  pdfUrl: string;
}

export interface ResultsPayload {
  student: {
    name: string;
    examNumber: string;
    school: string;
  };
  grades: ResultGrade[];
}
