(function (root) {
  function lib() {
    return root.RSSLib || {};
  }
  function parseSubscriptionLines(text) {
    const ok = [];
    const invalid = [];
    const seen = new Set();
    const lines = String(text == null ? '' : text).split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const idx = line.indexOf('###');
      if (idx === -1) {
        invalid.push({ raw: line, reason: '格式错误' });
        continue;
      }
      const name = line.slice(0, idx).trim();
      const url = line.slice(idx + 3).trim();
      if (!name) {
        invalid.push({ raw: line, reason: '名称为空' });
        continue;
      }
      let parsed;
      try {
        parsed = new URL(url);
      } catch (e) {
        parsed = null;
      }
      if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
        invalid.push({ raw: line, reason: '地址无效' });
        continue;
      }
      const hash = lib().makeFeedHash(url);
      if (seen.has(hash)) {
        invalid.push({ raw: line, reason: '重复地址' });
        continue;
      }
      seen.add(hash);
      ok.push({ name, url });
    }
    return { ok, invalid };
  }
  const exported = { parseSubscriptionLines };
  root.RSSLib = Object.assign(root.RSSLib || {}, exported);
  if (typeof module !== 'undefined' && module.exports) module.exports.RSSLib = root.RSSLib;
})(typeof globalThis !== 'undefined' ? globalThis : this);
