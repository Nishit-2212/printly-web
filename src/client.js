/**
 * The Printly client.
 *
 * Printly answers on loopback over plain http. The mixed-content spec treats
 * `http://127.0.0.1` as a trustworthy origin, so an https page may call it directly — there is
 * no certificate to install, no signing promise and no WebSocket handshake, which is the whole
 * reason this replaced QZ Tray.
 *
 * Deliberately built on bare `fetch` rather than an http library: the service wants no auth
 * header and no base URL from the host app, and its failures belong to the call site rather
 * than to a global error interceptor.
 */
import { PrintlyError } from "./errors.js";
import { toBase64 } from "./base64.js";
import { runBounded } from "./concurrency.js";

/** Where Printly listens unless the host app says otherwise. Matches the service's own default. */
export const DEFAULT_BASE_URL = "http://127.0.0.1:9110";

const DEFAULT_TIMEOUT_MS = 10000;
const HEALTH_TIMEOUT_MS = 2000;
const PDF_TIMEOUT_MS = 30000;

/**
 * Build a client bound to one Printly instance.
 *
 * Most apps want the module-level functions re-exported from the package root instead; this
 * exists for tests, and for the rare station that runs Printly on a non-default port.
 *
 * @param {{ baseUrl?: string, timeoutMs?: number, fetch?: typeof globalThis.fetch }} [options]
 */
export function createPrintly(options = {}) {
  const state = {
    baseUrl: trimSlash(options.baseUrl ?? DEFAULT_BASE_URL),
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    fetchImpl: options.fetch ?? null,
  };

  /** Point this client at a different Printly, e.g. from a runtime setting. */
  function configure(next = {}) {
    if (next.baseUrl !== undefined) state.baseUrl = trimSlash(next.baseUrl);
    if (next.timeoutMs !== undefined) state.timeoutMs = next.timeoutMs;
    if (next.fetch !== undefined) state.fetchImpl = next.fetch;
    return getConfig();
  }

  function getConfig() {
    return { baseUrl: state.baseUrl, timeoutMs: state.timeoutMs };
  }

  async function request(path, { method = "GET", body, timeoutMs, printer = null } = {}) {
    const doFetch = state.fetchImpl ?? globalThis.fetch;
    if (typeof doFetch !== "function") {
      throw new PrintlyError("No fetch implementation available.", { printer });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs ?? state.timeoutMs);
    let response;
    try {
      response = await doFetch(state.baseUrl + path, {
        method,
        signal: controller.signal,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      // A refused connection and an abort are indistinguishable to the operator and have the
      // same fix, so they collapse into one message rather than leaking AbortError.
      throw new PrintlyError("Printly is not reachable. Is it running in the system tray?", {
        status: 0,
        printer,
      });
    } finally {
      clearTimeout(timer);
    }

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new PrintlyError(payload.error || `Printly returned ${response.status}`, {
        status: response.status,
        jobId: payload.jobId ?? null,
        printer,
      });
    }
    return payload;
  }

  /**
   * Turn a reply that is merely *accepted* into an error.
   *
   * `request` throws only on a non-2xx status, and Printly answers **202** — which is 2xx — for
   * a job still in flight when the wait expired. Left unchecked that reads as a printed label,
   * which is the worst failure this module can produce: the flow moves on and the order is
   * marked printed while nothing came out of the printer.
   *
   * Only enforced when the caller actually waited. Passing no `waitMs` is a deliberate
   * fire-and-forget, and the queued reply is the honest answer to that.
   */
  function requirePrinted(payload, waitMs, printer) {
    if (waitMs > 0 && payload?.ok !== true) {
      throw new PrintlyError(
        payload?.error ||
          `The printer did not confirm the job within ${waitMs}ms — it may still be printing, or may have failed`,
        { status: 202, jobId: payload?.jobId ?? null, printer },
      );
    }
    return payload;
  }

  /** Raw health payload: version, per-printer status, whether the document lane is on. */
  function health() {
    return request("/health", { timeoutMs: HEALTH_TIMEOUT_MS });
  }

  /** True when Printly is running and answering. Never throws — it is a status check. */
  async function isReady() {
    try {
      return (await health()).ok === true;
    } catch {
      return false;
    }
  }

  /**
   * Every printer Printly knows about.
   * @param {"label"|"document"} [lane] restrict to one lane
   */
  function listPrinters(lane) {
    return request("/printers" + (lane ? `?lane=${encodeURIComponent(lane)}` : ""));
  }

  /**
   * Send a TSPL label down the fast label lane.
   *
   * @param {string} printer label printer name from Printly's config.json, e.g. "pack-1"
   * @param {string} tspl    the TSPL command string
   * @param {{ copies?: number, waitMs?: number }} [opts] `waitMs` blocks until the label really
   *        prints, which is what you want while validating against physical output
   */
  function printLabel(printer, tspl, { copies = 1, waitMs = 0 } = {}) {
    return request(withWait("/print", waitMs), {
      method: "POST",
      printer,
      timeoutMs: Math.max(DEFAULT_TIMEOUT_MS, waitMs + 2000),
      body: { printer, type: "tspl", data: tspl, copies },
    }).then((payload) => requirePrinted(payload, waitMs, printer));
  }

  /** Send raw bytes, binary-safe: TSPL with an embedded BITMAP, ZPL, EPL, … */
  function printRaw(printer, bytes, { copies = 1, waitMs = 0 } = {}) {
    return request(withWait("/print", waitMs), {
      method: "POST",
      printer,
      timeoutMs: Math.max(DEFAULT_TIMEOUT_MS, waitMs + 2000),
      body: { printer, type: "raw", encoding: "base64", data: toBase64(bytes), copies },
    }).then((payload) => requirePrinted(payload, waitMs, printer));
  }

  /**
   * Send a PDF to an OS printer through the document lane (courier labels, invoices).
   *
   * @param {string} printer OS printer name
   * @param {Uint8Array|ArrayBuffer|string} pdfBytes the PDF, or an already-base64 string
   * @param {{ copies?: number, waitMs?: number, options?: object }} [opts] `options` is the
   *        paper geometry — size, margins, orientation, colorType, density, scale, pageRange
   */
  function printPdf(printer, pdfBytes, { copies = 1, waitMs = 0, options: geometry } = {}) {
    return request(withWait("/print", waitMs), {
      method: "POST",
      printer,
      timeoutMs: Math.max(PDF_TIMEOUT_MS, waitMs + 2000),
      body: {
        printer,
        type: "pdf",
        encoding: "base64",
        data: toBase64(pdfBytes),
        copies,
        ...(geometry ? { options: geometry } : {}),
      },
    }).then((payload) => requirePrinted(payload, waitMs, printer));
  }

  /** Poll one job. `waitMs` blocks server-side until it settles or the wait expires. */
  function jobStatus(jobId, waitMs = 0) {
    return request(withWait(`/jobs/${encodeURIComponent(jobId)}`, waitMs), {
      timeoutMs: Math.max(DEFAULT_TIMEOUT_MS, waitMs + 2000),
    });
  }

  /** Drop and reopen every printer socket — the "it wedged, kick it" button. */
  function reconnectAll() {
    return request("/reconnect", { method: "POST" });
  }

  /**
   * Print many labels with bounded concurrency.
   *
   * @param {Array<{ printer: string, tspl: string, copies?: number, waitMs?: number }>} jobs
   * @param {{ concurrency?: number, onProgress?: (done: number, total: number) => void }} [opts]
   * @returns {Promise<{ sent: number, failed: number, results: Array<object> }>}
   */
  async function printLabelBatch(jobs, { concurrency = 5, onProgress } = {}) {
    const list = Array.isArray(jobs) ? jobs : [];
    let done = 0;
    const results = await runBounded(
      list,
      async (job) => {
        const reply = await printLabel(job.printer, job.tspl, {
          copies: job.copies ?? 1,
          waitMs: job.waitMs ?? 0,
        });
        onProgress?.(++done, list.length);
        return reply;
      },
      concurrency,
    );
    return {
      sent: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
      results,
    };
  }

  return {
    configure,
    getConfig,
    health,
    isReady,
    listPrinters,
    printLabel,
    printRaw,
    printPdf,
    printLabelBatch,
    jobStatus,
    reconnectAll,
  };
}

function withWait(path, waitMs) {
  return waitMs > 0 ? `${path}?wait=${waitMs}` : path;
}

function trimSlash(url) {
  return String(url).replace(/\/+$/, "");
}
