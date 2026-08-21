/** Type definitions for printly-web. Hand-written: the package ships plain ESM, no build step. */

/** Which pipeline a job takes. Label is a raw socket; document goes through the OS spooler. */
export type Lane = "label" | "document";

/** Bytes accepted anywhere a payload is taken. A string is assumed to be base64 already. */
export type Payload = Uint8Array | ArrayBuffer | string;

export interface HealthPayload {
  ok: boolean;
  service: string;
  version: string;
  uptimeMs: number;
  printers: Record<string, "online" | "offline">;
  documentLane: boolean;
  documentPrinters: number;
}

export interface Printer {
  name: string;
  lane: Lane;
  /** Label lane only. */
  host?: string;
  port?: number;
  online?: boolean;
  queued?: number;
  printed?: number;
  failed?: number;
  /** Document lane only. */
  default?: boolean;
  acceptsPdf?: boolean;
  acceptingJobs?: boolean;
}

export interface JobReply {
  jobId: string;
  printer: string;
  state: "queued" | "printing" | "done" | "failed";
  /** True only when the job really printed. A 202 reply has this false or absent. */
  ok?: boolean;
  durationMs?: number;
  error?: string;
}

/** Paper geometry for a document-lane job. Every field is optional, and absent is not a default. */
export interface PageOptions {
  size?: { width: number; height: number; units?: "in" | "mm" | "cm" | "pt" };
  margins?: { top?: number; right?: number; bottom?: number; left?: number };
  orientation?: "portrait" | "landscape" | "reverse-landscape";
  colorType?: "color" | "grayscale" | "blackwhite";
  /** Rasterisation dpi, 25–2400. */
  density?: number;
  scale?: "actual" | "fit" | "fit-to-page";
  /** One 1-based range: "1", "2-4", or "2-" for page 2 to the end. */
  pageRange?: string;
}

export interface PrintOptions {
  copies?: number;
  /** Block until the job really prints. Without it the call is fire-and-forget. */
  waitMs?: number;
}

export interface PdfPrintOptions extends PrintOptions {
  options?: PageOptions;
}

export interface LabelJob {
  printer: string;
  tspl: string;
  copies?: number;
  waitMs?: number;
}

export type BatchResult<T> = { ok: true; value: T } | { ok: false; error: unknown };

export interface BatchReply {
  sent: number;
  failed: number;
  results: Array<BatchResult<JobReply>>;
}

export interface PrintlyConfig {
  baseUrl: string;
  timeoutMs: number;
}

export interface PrintlyOptions extends Partial<PrintlyConfig> {
  fetch?: typeof globalThis.fetch;
}

/** Every failure this client raises. */
export class PrintlyError extends Error {
  constructor(
    message: string,
    detail?: { status?: number; jobId?: string | null; printer?: string | null },
  );
  name: "PrintlyError";
  /** HTTP status, or 0 when Printly could not be reached at all. */
  status: number;
  jobId: string | null;
  printer: string | null;
  /** Printly is not running. */
  readonly isOffline: boolean;
  /** Accepted but never confirmed as printed — the label may or may not have come out. */
  readonly isUnconfirmed: boolean;
}

export interface PrintlyClient {
  configure(next: PrintlyOptions): PrintlyConfig;
  getConfig(): PrintlyConfig;
  health(): Promise<HealthPayload>;
  isReady(): Promise<boolean>;
  listPrinters(lane?: Lane): Promise<Printer[]>;
  printLabel(printer: string, tspl: string, options?: PrintOptions): Promise<JobReply>;
  printRaw(printer: string, bytes: Payload, options?: PrintOptions): Promise<JobReply>;
  printPdf(printer: string, pdfBytes: Payload, options?: PdfPrintOptions): Promise<JobReply>;
  printLabelBatch(
    jobs: LabelJob[],
    options?: { concurrency?: number; onProgress?: (done: number, total: number) => void },
  ): Promise<BatchReply>;
  jobStatus(jobId: string, waitMs?: number): Promise<JobReply>;
  reconnectAll(): Promise<{ ok: boolean }>;
}

export declare const DEFAULT_BASE_URL: string;

export declare function createPrintly(options?: PrintlyOptions): PrintlyClient;

export declare const printly: PrintlyClient;

export declare const configurePrintly: PrintlyClient["configure"];
export declare const getPrintlyConfig: PrintlyClient["getConfig"];
export declare const health: PrintlyClient["health"];
export declare const isReady: PrintlyClient["isReady"];
export declare const listPrinters: PrintlyClient["listPrinters"];
export declare const printLabel: PrintlyClient["printLabel"];
export declare const printRaw: PrintlyClient["printRaw"];
export declare const printPdf: PrintlyClient["printPdf"];
export declare const printLabelBatch: PrintlyClient["printLabelBatch"];
export declare const jobStatus: PrintlyClient["jobStatus"];
export declare const reconnectAll: PrintlyClient["reconnectAll"];

export declare function runBounded<T, R>(
  items: T[],
  task: (item: T, index: number) => Promise<R>,
  limit?: number,
): Promise<Array<BatchResult<R>>>;

export declare function toBase64(bytes: Payload): string;
