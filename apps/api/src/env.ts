export interface WorkflowInstance {
  id: string;
  status(): Promise<unknown>;
}

export interface WorkflowBinding<Params> {
  create(options: { id?: string; params: Params }): Promise<WorkflowInstance>;
  get(id: string): Promise<WorkflowInstance>;
}

export interface CropRegion {
  itemId: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

export type ScanRotation = 0 | 90 | 180 | 270;

export interface IngestionParams {
  paperId: string;
  examId: string;
  studentId?: string;
  scanKey: string;
  cropRegions?: CropRegion[];
  rotation?: ScanRotation;
}

export interface PublishParams {
  examId: string;
}

export interface IngestQueueMessage extends IngestionParams {
  type: "ingest";
}

export interface NotifyQueueMessage {
  type: "notify";
  notificationId: string;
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
  // Logpush (audit archive to R2). Ops provisions the token + R2 destination.
  CF_API_TOKEN?: string;
  LOGPUSH_R2_DESTINATION?: string;
  LOGPUSH_DATASET?: string;
}
