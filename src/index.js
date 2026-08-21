/**
 * printly-web — browser client for the Printly local print service.
 *
 * The default export surface is a single shared client, because a page has exactly one Printly
 * to talk to and threading an instance through every component buys nothing:
 *
 *   import { printLabel, configurePrintly } from "printly-web";
 *
 *   configurePrintly({ baseUrl: "http://127.0.0.1:9110" }); // once, at app start
 *   await printLabel("pack-1", tspl, { waitMs: 4000 });
 *
 * `createPrintly()` is there for tests and for a station running Printly on another port.
 */
import { createPrintly } from "./client.js";

export { createPrintly, DEFAULT_BASE_URL } from "./client.js";
export { PrintlyError } from "./errors.js";
export { runBounded } from "./concurrency.js";
export { toBase64 } from "./base64.js";

/** The shared client every module-level function below is bound to. */
export const printly = createPrintly();

/**
 * Point the shared client at a different Printly. Call once during app startup.
 *
 * The bound functions close over mutable state rather than reading a module variable, so they
 * keep stable identities across a reconfigure — a `useEffect` dependency on `printLabel` does
 * not re-fire, and a memoised component does not re-render.
 */
export const configurePrintly = printly.configure;
export const getPrintlyConfig = printly.getConfig;

export const health = printly.health;
export const isReady = printly.isReady;
export const listPrinters = printly.listPrinters;
export const printLabel = printly.printLabel;
export const printRaw = printly.printRaw;
export const printPdf = printly.printPdf;
export const printLabelBatch = printly.printLabelBatch;
export const jobStatus = printly.jobStatus;
export const reconnectAll = printly.reconnectAll;
