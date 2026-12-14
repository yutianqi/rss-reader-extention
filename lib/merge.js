(function (root) {
  const DEFAULT_STARRED_LIMIT = 500;

  function mergeArticles(existing, incoming, limit, deletedIds, starredLimit) {
    const max = typeof limit === 'number' ? limit : 200;
    const maxStarred = typeof starredLimit === 'number' ? starredLimit : DEFAULT_STARRED_LIMIT;
    const deleted = deletedIds instanceof Set ? deletedIds : new Set();
    const byId = new Map();
    const order = [];

    for (const e of existing || []) {
      if (!e || e.id == null || deleted.has(e.id)) continue;
      if (!byId.has(e.id)) order.push(e.id);
      byId.set(e.id, {
        id: e.id,
        title: e.title,
        link: e.link,
        pubDate: e.pubDate,
        summary: e.summary || '',
        read: !!e.read,
        starred: !!e.starred
      });
    }

    for (const n of incoming || []) {
      if (!n || n.id == null || deleted.has(n.id)) continue;
      const prev = byId.get(n.id);
      if (prev) {
        prev.title = n.title;
        prev.link = n.link;
        prev.summary = n.summary || '';
      } else {
        order.push(n.id);
        byId.set(n.id, {
          id: n.id,
          title: n.title,
          link: n.link,
          pubDate: n.pubDate,
          summary: n.summary || '',
          read: false,
          starred: false
        });
      }
    }

    const out = order.map(id => byId.get(id));
    out.sort((a, b) => (b.pubDate || 0) - (a.pubDate || 0));

    const starredAll = out.filter(a => a.starred);
    const starred = starredAll.slice(0, Math.max(0, maxStarred));
    const rest = out.filter(a => !a.starred);
    const room = Math.max(0, max - starred.length);
    return starred.concat(rest.slice(0, room));
  }

  const exported = { mergeArticles };
  root.RSSLib = Object.assign(root.RSSLib || {}, exported);
  if (typeof module !== 'undefined' && module.exports) module.exports.RSSLib = root.RSSLib;
})(typeof globalThis !== 'undefined' ? globalThis : this);
