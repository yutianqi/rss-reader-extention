(function (root) {
  function patchArticle(list, articleId, patch) {
    return (list || []).map((a) => (a && a.id === articleId ? Object.assign({}, a, patch) : a));
  }

  function removeArticle(list, articleId) {
    return (list || []).filter((a) => !(a && a.id === articleId));
  }

  function summarizeUnread(articlesMap) {
    const summary = {};
    const map = articlesMap || {};
    for (const feedId of Object.keys(map)) {
      const list = map[feedId] || [];
      let count = 0;
      for (const a of list) if (a && !a.read) count++;
      summary[feedId] = count;
    }
    return summary;
  }

  function totalUnread(summary) {
    let total = 0;
    for (const feedId of Object.keys(summary || {})) total += summary[feedId] || 0;
    return total;
  }

  const FEED_PREFIX = 'articles:';

  function countUnread(list) {
    let count = 0;
    for (const a of list || []) if (a && !a.read) count++;
    return count;
  }

  function collectStarredFromMap(articlesMap, feedNameById) {
    const names = feedNameById || {};
    const items = [];
    const map = articlesMap || {};
    for (const feedId of Object.keys(map)) {
      for (const a of map[feedId] || []) {
        if (a && a.starred) {
          items.push(Object.assign({ feedId, feedName: names[feedId] || '' }, a));
        }
      }
    }
    items.sort((a, b) => (b.pubDate || 0) - (a.pubDate || 0));
    return items;
  }

  function summaryFromChanges(prevSummary, changes) {
    const next = Object.assign({}, prevSummary || {});
    const map = changes || {};
    for (const key of Object.keys(map)) {
      if (key.indexOf(FEED_PREFIX) !== 0) continue;
      const feedId = key.slice(FEED_PREFIX.length);
      const change = map[key] || {};
      if (Array.isArray(change.newValue)) {
        next[feedId] = countUnread(change.newValue);
      } else {
        delete next[feedId];
      }
    }
    return next;
  }

  const exported = { patchArticle, removeArticle, summarizeUnread, totalUnread, summaryFromChanges, countUnread, collectStarredFromMap };
  root.RSSLib = Object.assign(root.RSSLib || {}, exported);
  if (typeof module !== 'undefined' && module.exports) module.exports.RSSLib = root.RSSLib;
})(typeof globalThis !== 'undefined' ? globalThis : this);
