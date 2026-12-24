(function (root) {
  function resolveFeedIcon(rawIcon, feedUrl, siteUrl) {
    try {
      if (rawIcon) return new URL(rawIcon, feedUrl).href;
    } catch (e) { /* ignore, fall through to favicon */ }
    try {
      if (siteUrl) return new URL('/favicon.ico', siteUrl).href;
    } catch (e) { /* ignore, fall through to feed url */ }
    try {
      return new URL('/favicon.ico', feedUrl).href;
    } catch (e) {
      return '';
    }
  }

  const exported = { resolveFeedIcon };
  root.RSSLib = Object.assign(root.RSSLib || {}, exported);
  if (typeof module !== 'undefined' && module.exports) module.exports.RSSLib = root.RSSLib;
})(typeof globalThis !== 'undefined' ? globalThis : this);
