/**
 * Run `task` over `items` with at most `limit` in flight.
 *
 * A `for + await` loop is the usual shape and it serialises the whole batch, which stays the
 * bottleneck no matter how fast Printly is. Results come back in input order and one failure
 * does not cancel the rest, because bulk printing has to report partial success honestly.
 *
 * @template T, R
 * @param {T[]} items
 * @param {(item: T, index: number) => Promise<R>} task
 * @param {number} [limit]
 * @returns {Promise<Array<{ ok: true, value: R } | { ok: false, error: unknown }>>}
 */
export async function runBounded(items, task, limit = 5) {
  const list = Array.isArray(items) ? items : [];
  const results = new Array(list.length);
  let cursor = 0;

  async function worker() {
    while (cursor < list.length) {
      const index = cursor++;
      try {
        results[index] = { ok: true, value: await task(list[index], index) };
      } catch (error) {
        results[index] = { ok: false, error };
      }
    }
  }

  const workers = Math.max(1, Math.min(limit, list.length));
  await Promise.all(Array.from({ length: workers }, worker));
  return results;
}
