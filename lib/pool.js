(function (root) {
  async function runPool(items, worker, concurrency) {
    const list = Array.isArray(items) ? items : [];
    const limit = Math.max(1, Math.floor(concurrency) || 1);
    const results = new Array(list.length);
    let next = 0;

    async function drain() {
      while (next < list.length) {
        const i = next++;
        try {
          results[i] = { status: 'fulfilled', value: await worker(list[i], i) };
        } catch (e) {
          results[i] = { status: 'rejected', reason: e };
        }
      }
    }

    const runners = [];
    const n = Math.min(limit, list.length);
    for (let k = 0; k < n; k++) runners.push(drain());
    await Promise.all(runners);
    return results;
  }

  const exported = { runPool };
  root.RSSLib = Object.assign(root.RSSLib || {}, exported);
  if (typeof module !== 'undefined' && module.exports) module.exports.RSSLib = root.RSSLib;
})(typeof globalThis !== 'undefined' ? globalThis : this);
