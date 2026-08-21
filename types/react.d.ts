/** Type definitions for printly-web/react. */
import type { JobReply, Lane, PrintlyClient, Printer, PrintlyError } from "./index.js";

export interface UsePrintlyOptions {
  /** Restrict to one lane — "document" for PDFs, "label" for TSPL. */
  lane?: Lane;
  /** Keep the status fresh on an interval. Default true. */
  poll?: boolean;
  /** Poll interval in ms. Default 5000. */
  pollMs?: number;
}

export interface UsePrintlyResult {
  /** Printly answered the last poll. */
  ready: boolean;
  error: PrintlyError | null;
  /** Everything Printly reported, offline printers included. */
  printers: Printer[];
  /** Only those that can currently take a job. */
  usablePrinters: Printer[];
  /** Names of `usablePrinters`, trimmed, deduped and sorted — ready for a dropdown. */
  printerNames: string[];
  refresh: () => Promise<Printer[]>;
  printLabel: PrintlyClient["printLabel"];
  printRaw: PrintlyClient["printRaw"];
  printPdf: PrintlyClient["printPdf"];
  printLabelBatch: PrintlyClient["printLabelBatch"];
  jobStatus: PrintlyClient["jobStatus"];
  reconnectAll: PrintlyClient["reconnectAll"];
}

export declare function usePrintly(options?: UsePrintlyOptions): UsePrintlyResult;

/** Trim, drop blanks, dedupe and sort printer names. Exported for lists built outside the hook. */
export declare function printerNamesOf(printers: Array<Printer | string>): string[];

export default usePrintly;

export type { JobReply, Lane, Printer };
