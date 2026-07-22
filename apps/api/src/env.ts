export interface WorkflowInstance {
  id: string;
  status(): Promise<unknown>;
}

export interface WorkflowBinding<Params> {
  create(options: { id?: string; params: Params }): Promise<WorkflowInstance>;
  get(id: string): Promise<WorkflowInstance>;
}

export interface IngestionParams {
  paperId: string;
  examId: string;
  studentId?: string;
  scanKey: string;
}

export interface PublishParams {
  examId: string;
}

export interface IngestQueueMessage extends IngestionParams {
  type: "ingest";
}

export interface NotifyQueueMessage {
  type: "notify";
  examId: string;
  studentId?: string;
  guardianEmail?: string;
  pdfKey?: string;
}

export interface Env {
  DB?: D1Database;
  CACHE?: KVNamespace;
  SCANS?: R2Bucket;
  PDFS?: R2Bucket;
  GRADING_POOL: DurableObjectNamespace;
  PROGRESS: DurableObjectNamespace;
  AUDIT: DurableObjectNamespace;
  INGEST_QUEUE?: Queue<IngestQueueMessage>;
  NOTIFY_QUEUE?: Queue<NotifyQueueMessage>;
  INGESTION?: WorkflowBinding<IngestionParams>;
  PUBLISH?: WorkflowBinding<PublishParams>;
  AI?: Ai;
  ANSWERS?: VectorizeIndex;
  IMAGES?: ImagesBinding;
  BROWSER?: BrowserRun;
  METRICS?: AnalyticsEngineDataset;
  ASSETS?: Fetcher;
  LEGACY_DB?: Hyperdrive;
  SEND_EMAIL?: SendEmail;
  TURNSTILE_SECRET?: string;
  TURNSTILE_VERIFY_URL?: string;
  AI_GATEWAY_ID?: string;
  ACCOUNT_ID?: string;
  CONFLICT_THRESHOLD?: string;
  POLICY_AUD?: string;
  TEAM_DOMAIN?: string;
}
