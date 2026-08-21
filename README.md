# printly-web

Browser client for **Printly**, the local print service: TSPL labels and PDF documents straight
from a web app.

No certificate, no signing promise, no WebSocket. Printly answers on `http://127.0.0.1:9110`,
and the mixed-content spec treats loopback as a trustworthy origin, so an https page may call it
directly.

> This package is only the client. **Printly itself is a separate desktop service** that runs on
> the machine holding the printers — install that first, or every call here reports as offline.

```bash
npm install printly-web
```

## Use

```js
import { printLabel, printPdf, listPrinters, PrintlyError } from "printly-web";

// A label. Without waitMs this returns as soon as the job is queued.
await printLabel("pack-1", "SIZE 50 mm,25 mm\nGAP 2 mm,0\nCLS\nPRINT 1\n");

// A courier label, waiting until it really printed.
try {
  await printPdf("TSC TE244", pdfBytes, {
    waitMs: 8000,
    options: { size: { width: 4, height: 6, units: "in" }, density: 203, scale: "fit" },
  });
} catch (err) {
  if (err instanceof PrintlyError && err.isOffline) {
    // Printly is not running — tell the operator to start it, do not retry.
  }
}
```

### React

```jsx
import { usePrintly } from "printly-web/react";

function PrinterPicker() {
  const { ready, printerNames, printPdf } = usePrintly({ lane: "document" });
  if (!ready) return <span>Printly is not running</span>;
  return <select>{printerNames.map((n) => <option key={n}>{n}</option>)}</select>;
}
```

`usePrintly` polls every 5s and only re-renders when a printer actually appears, disappears or
changes state.

### Pointing at another Printly

The default is `http://127.0.0.1:9110`. Override it once at app start:

```js
import { configurePrintly } from "printly-web";
configurePrintly({ baseUrl: import.meta.env.VITE_PRINTLY_URL });
```

The exported functions keep stable identities across a reconfigure, so a `useEffect` dependency
on one of them does not re-fire.

For tests, or a page talking to two instances, build an isolated client instead:

```js
import { createPrintly } from "printly-web";
const printly = createPrintly({ baseUrl: "http://127.0.0.1:9200", fetch: myFetch });
```

## `waitMs`, and why a 202 is not a success

Printly answers **202** when a job was still in flight as the wait expired. 202 is a 2xx, so a
plain `fetch().ok` check reads it as printed — and a packing flow then marks the order done while
nothing came out of the printer.

This client refuses to do that. When you pass `waitMs`, a reply that is not `ok: true` is thrown
as a `PrintlyError` with `status: 202` and `isUnconfirmed === true`. Without `waitMs` the call is
an explicit fire-and-forget and the queued reply resolves normally.

```js
await printLabel("pack-1", tspl);                  // resolves once queued
await printLabel("pack-1", tspl, { waitMs: 4000 }); // resolves only once it really printed
```

## API

| Function | Notes |
|---|---|
| `health()` | version, per-printer status, document-lane state |
| `isReady()` | `true`/`false`, never throws |
| `listPrinters(lane?)` | `lane` is `"label"` or `"document"` |
| `printLabel(printer, tspl, opts?)` | fast label lane, raw socket |
| `printRaw(printer, bytes, opts?)` | binary-safe: TSPL with a BITMAP, ZPL, EPL |
| `printPdf(printer, bytes, opts?)` | document lane; `opts.options` is the paper geometry |
| `printLabelBatch(jobs, opts?)` | bounded concurrency, reports partial success |
| `jobStatus(jobId, waitMs?)` | poll one job |
| `reconnectAll()` | drop and reopen every printer socket |
| `runBounded(items, task, limit?)` | the concurrency helper, for your own batches |

`opts` is `{ copies, waitMs }`, plus `options` for `printPdf` — the paper geometry, which mirrors
the object QZ Tray took via `qz.configs.create(...)`, so values calibrated against physical output
under QZ carry over unchanged:

| Field | Accepted |
|---|---|
| `size` | positive `width`/`height`; `units` is `in` (default), `mm`, `cm` or `pt` |
| `margins` | `top`/`right`/`bottom`/`left`, same units as `size`, never negative |
| `orientation` | `portrait`, `landscape`, `reverse-landscape` |
| `colorType` | `color`, `grayscale`, `blackwhite` |
| `density` | rasterisation dpi, 25–2400 |
| `scale` | `actual`, `fit` (shrink only), `fit-to-page` (scale either way) |
| `pageRange` | one 1-based range: `1`, `2-4`, or `2-` for page 2 to the end |

Every field is optional, and **absent is not the same as a default**: omitting `orientation`
leaves the driver's own default in force, which some invoice profiles rely on. A value Printly
cannot make sense of is a 400, not a silent fallback — these numbers are hardware-calibrated, and
quietly ignoring a typo prints a label the courier's scanner rejects.

## Errors

Everything throws `PrintlyError`, carrying `status`, `jobId` and `printer`:

| Check | Means |
|---|---|
| `err.isOffline` (`status === 0`) | Printly is not running |
| `err.isUnconfirmed` (`status === 202`) | accepted, never confirmed — may or may not have printed |
| `status: 404` | unknown printer or job |
| `status: 502` | the printer refused or failed |
| `status: 503` | queue full |

## Versioning

The major version tracks Printly's HTTP contract. A client on `1.x` talks to a service on `1.x`;
check `health().version` if a station might be running an older build.

## Tests

```bash
npm test
```
