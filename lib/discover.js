(function (root) {
  const FEED_TYPES = [
    'application/rss+xml',
    'application/atom+xml',
    'application/feed+json',
    'application/json',
    'application/rdf+xml',
    'text/xml',
    'application/xml'
  ];

  function attr(tagText, name) {
    const re = new RegExp(name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')', 'i');
    const m = tagText.match(re);
    if (!m) return '';
    return m[2] != null ? m[2] : (m[3] != null ? m[3] : '');
  }

  function parseFeedLinks(html, baseUrl) {
    const text = String(html == null ? '' : html);
    if (!text) return [];
    const linkTags = text.match(/<link\b[^>]*>/gi) || [];
    const out = [];
    const seen = new Set();
    for (const tag of linkTags) {
      const rel = attr(tag, 'rel').toLowerCase();
      if (!rel.split(/\s+/).includes('alternate')) continue;
      const type = attr(tag, 'type').toLowerCase().trim();
      if (!type || !FEED_TYPES.includes(type)) continue;
      const href = attr(tag, 'href').trim();
      if (!href) continue;
      let abs;
      try {
        abs = new URL(href, baseUrl).href;
      } catch (e) {
        continue;
      }
      if (seen.has(abs)) continue;
      seen.add(abs);
      out.push(abs);
    }
    return out;
  }

  const exported = { parseFeedLinks };
  root.RSSLib = Object.assign(root.RSSLib || {}, exported);
  if (typeof module !== 'undefined' && module.exports) module.exports.RSSLib = root.RSSLib;
})(typeof globalThis !== 'undefined' ? globalThis : this);
