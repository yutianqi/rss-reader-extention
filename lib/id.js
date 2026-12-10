(function (root) {
  function djb2(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return 'h' + h.toString(36);
  }
  function makeArticleId(a) {
    if (a.guid) return String(a.guid);
    if (a.link) return String(a.link);
    return djb2(String(a.title || '') + '|' + String(a.pubDate || 0));
  }
  function normalizeUrl(url) {
    const raw = String(url == null ? '' : url).trim();
    try {
      const u = new URL(raw);
      let path = u.pathname || '/';
      if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
      return (u.protocol + '//' + u.host.toLowerCase() + path + u.search + u.hash).toLowerCase();
    } catch (e) {
      return raw.toLowerCase();
    }
  }
  function makeFeedHash(url) {
    return djb2(normalizeUrl(url));
  }
  const lib = { djb2, makeArticleId, makeFeedHash, normalizeUrl };
  root.RSSLib = Object.assign(root.RSSLib || {}, lib);
  if (typeof module !== 'undefined' && module.exports) module.exports.RSSLib = root.RSSLib;
})(typeof globalThis !== 'undefined' ? globalThis : this);
