/**
 * React binding for Printly — `printly-web/react`.
 *
 * Split into its own entry point so a non-React consumer never pulls React in; `react` is an
 * optional peer dependency and only this module imports it.
 *
 * Unlike QZ Tray there is no connect handshake to model: Printly either answers on loopback or
 * it does not, so "connecting" is just listing its printers. The poll is what keeps a status
 * badge honest when the service is restarted or a printer drops offline mid-shift.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { printly } from "./index.js";

const POLL_MS = 5000;

/** Trim, drop blanks, dedupe, sort case-insensitively — the shape a printer dropdown wants. */
export function printerNamesOf(printers) {
  const names = (Array.isArray(printers) ? printers : [])
    .map((p) => (typeof p === "string" ? p : p?.name))
    .map((name) => (typeof name === "string" ? name.trim() : ""))
    .filter(Boolean);
  return [...new Set(names)].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
}

/**
 * Identity of a printer list, so an unchanged poll does not re-render the page.
 *
 * Every field that a caller can branch on has to be in here — a printer going offline must
 * change the fingerprint, or the badge would keep claiming it is up.
 */
function fingerprint(printers) {
  return (Array.isArray(printers) ? printers : [])
    .map((p) => `${p?.name}:${p?.online}:${p?.acceptsPdf}:${p?.acceptingJobs}`)
    .join("|");
}

/**
 * Live view of Printly plus its print functions.
 *
 * @param {{ lane?: "label"|"document", poll?: boolean, pollMs?: number }} [options]
 *   `lane` restricts to one lane — "document" for PDFs, "label" for TSPL.
 *   `poll` keeps the status fresh on an interval (default true).
 */
export function usePrintly({ lane, poll = true, pollMs = POLL_MS } = {}) {
  const [ready, setReady] = useState(false);
  const [printers, setPrinters] = useState([]);
  const [error, setError] = useState(null);
  const mounted = useRef(true);
  const signature = useRef("");

  const refresh = useCallback(async () => {
    try {
      const list = await printly.listPrinters(lane);
      if (!mounted.current) return list;
      const next = fingerprint(list);
      if (next !== signature.current) {
        signature.current = next;
        setPrinters(Array.isArray(list) ? list : []);
      }
      setReady(true);
      setError(null);
      return list;
    } catch (err) {
      if (!mounted.current) return [];
      signature.current = "";
      setPrinters([]);
      setReady(false);
      setError(err);
      return [];
    }
  }, [lane]);

  useEffect(() => {
    mounted.current = true;
    refresh();
    if (!poll) {
      return () => {
        mounted.current = false;
      };
    }
    const timer = setInterval(refresh, pollMs);
    return () => {
      mounted.current = false;
      clearInterval(timer);
    };
  }, [poll, pollMs, refresh]);

  // Printers that can actually take a job. Printly reports acceptsPdf per OS printer on the
  // document lane; a label-lane printer reports online instead, so neither alone is enough.
  const usablePrinters = useMemo(
    () => printers.filter((p) => p?.acceptsPdf !== false && p?.online !== false),
    [printers],
  );

  const printerNames = useMemo(() => printerNamesOf(usablePrinters), [usablePrinters]);

  return {
    ready,
    error,
    printers,
    usablePrinters,
    printerNames,
    refresh,
    printLabel: printly.printLabel,
    printRaw: printly.printRaw,
    printPdf: printly.printPdf,
    printLabelBatch: printly.printLabelBatch,
    jobStatus: printly.jobStatus,
    reconnectAll: printly.reconnectAll,
  };
}

export default usePrintly;
