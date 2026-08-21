import { test } from "node:test";
import assert from "node:assert/strict";

import { createPrintly } from "../src/index.js";
import { PrintlyError } from "../src/errors.js";
import { runBounded } from "../src/concurrency.js";

/** A fetch stub that records calls and replies from a queue. */
function stubFetch(replies) {
  const calls = [];
  const queue = [...replies];
  const impl = async (url, init) => {
    calls.push({ url, init, body: init?.body ? JSON.parse(init.body) : undefined });
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (next instanceof Error) throw next;
    return {
      ok: next.status >= 200 && next.status < 300,
      status: next.status,
      json: async () => next.body,
    };
  };
  return { impl, calls };
}

test("a 202 with ok:false is an error when the caller waited", async () => {
  const { impl } = stubFetch([{ status: 202, body: { jobId: "j_7", state: "queued" } }]);
  const printly = createPrintly({ fetch: impl });

  await assert.rejects(
    () => printly.printLabel("pack-1", "SIZE 50 mm,25 mm", { waitMs: 4000 }),
    (err) => {
      assert.ok(err instanceof PrintlyError);
      assert.equal(err.status, 202);
      assert.equal(err.jobId, "j_7");
      assert.equal(err.printer, "pack-1");
      assert.equal(err.isUnconfirmed, true);
      return true;
    },
    "a job that never confirmed must not read as printed",
  );
});

test("the same 202 resolves when the caller did not wait", async () => {
  const { impl } = stubFetch([{ status: 202, body: { jobId: "j_8", state: "queued" } }]);
  const printly = createPrintly({ fetch: impl });

  const reply = await printly.printLabel("pack-1", "SIZE 50 mm,25 mm");
  assert.equal(reply.jobId, "j_8", "fire-and-forget is a deliberate choice, not a failure");
});

test("a confirmed print resolves", async () => {
  const { impl } = stubFetch([
    { status: 200, body: { jobId: "j_9", state: "done", ok: true, durationMs: 3 } },
  ]);
  const printly = createPrintly({ fetch: impl });

  const reply = await printly.printLabel("pack-1", "TSPL", { waitMs: 4000 });
  assert.equal(reply.ok, true);
});

test("a non-2xx carries the service's own error text", async () => {
  const { impl } = stubFetch([{ status: 404, body: { ok: false, error: "unknown printer 'nope'" } }]);
  const printly = createPrintly({ fetch: impl });

  await assert.rejects(
    () => printly.printLabel("nope", "TSPL"),
    (err) => {
      assert.equal(err.message, "unknown printer 'nope'");
      assert.equal(err.status, 404);
      return true;
    },
  );
});

test("an unreachable service reports as offline, not as an AbortError", async () => {
  const { impl } = stubFetch([new TypeError("fetch failed")]);
  const printly = createPrintly({ fetch: impl });

  await assert.rejects(
    () => printly.health(),
    (err) => {
      assert.ok(err instanceof PrintlyError);
      assert.equal(err.status, 0);
      assert.equal(err.isOffline, true);
      assert.match(err.message, /not reachable/);
      return true;
    },
  );
});

test("isReady swallows an unreachable service", async () => {
  const { impl } = stubFetch([new TypeError("fetch failed")]);
  const printly = createPrintly({ fetch: impl });
  assert.equal(await printly.isReady(), false);
});

test("wait, lane and base url land in the request", async () => {
  const { impl, calls } = stubFetch([{ status: 200, body: { ok: true } }]);
  const printly = createPrintly({ fetch: impl, baseUrl: "http://127.0.0.1:9999/" });

  await printly.listPrinters("document");
  assert.equal(calls[0].url, "http://127.0.0.1:9999/printers?lane=document");

  await printly.printLabel("pack-1", "TSPL", { waitMs: 1500 });
  assert.equal(calls[1].url, "http://127.0.0.1:9999/print?wait=1500");
  assert.deepEqual(calls[1].body, {
    printer: "pack-1",
    type: "tspl",
    data: "TSPL",
    copies: 1,
  });
});

test("configure retargets the shared functions without changing their identity", async () => {
  const { impl, calls } = stubFetch([{ status: 200, body: { ok: true } }]);
  const printly = createPrintly({ fetch: impl });
  const before = printly.listPrinters;

  printly.configure({ baseUrl: "http://127.0.0.1:9200" });
  assert.equal(printly.listPrinters, before, "a reconfigure must not churn React dependencies");

  await printly.listPrinters();
  assert.equal(calls[0].url, "http://127.0.0.1:9200/printers");
});

test("pdf geometry is passed through, and omitted when absent", async () => {
  const { impl, calls } = stubFetch([{ status: 200, body: { ok: true } }]);
  const printly = createPrintly({ fetch: impl });
  const geometry = { size: { width: 4, height: 6, units: "in" }, scale: "fit" };

  await printly.printPdf("TSC TE244", new Uint8Array([1, 2, 3]), { options: geometry });
  assert.deepEqual(calls[0].body.options, geometry);

  await printly.printPdf("TSC TE244", new Uint8Array([1, 2, 3]));
  assert.ok(
    !("options" in calls[1].body),
    "absent geometry must stay absent — the driver's own default is load-bearing",
  );
});

test("a batch reports partial success rather than dying on the first failure", async () => {
  let call = 0;
  const impl = async () => {
    call += 1;
    const failed = call === 2;
    return {
      ok: !failed,
      status: failed ? 502 : 200,
      json: async () => (failed ? { error: "printer offline" } : { ok: true, jobId: `j_${call}` }),
    };
  };
  const printly = createPrintly({ fetch: impl });

  const progress = [];
  const reply = await printly.printLabelBatch(
    [
      { printer: "pack-1", tspl: "A" },
      { printer: "pack-1", tspl: "B" },
      { printer: "pack-1", tspl: "C" },
    ],
    { concurrency: 1, onProgress: (done, total) => progress.push(`${done}/${total}`) },
  );

  assert.equal(reply.sent, 2);
  assert.equal(reply.failed, 1);
  assert.equal(reply.results.length, 3);
  assert.equal(reply.results[1].ok, false);
  assert.deepEqual(progress, ["1/3", "2/3"], "progress counts only what actually went out");
});

test("runBounded keeps input order and caps concurrency", async () => {
  let live = 0;
  let peak = 0;
  const results = await runBounded(
    [40, 10, 30, 5, 20],
    async (ms) => {
      live += 1;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, ms));
      live -= 1;
      return ms;
    },
    2,
  );

  assert.equal(peak, 2);
  assert.deepEqual(
    results.map((r) => r.value),
    [40, 10, 30, 5, 20],
  );
});

test("runBounded on an empty list does not hang", async () => {
  assert.deepEqual(await runBounded([], async () => 1, 5), []);
});
