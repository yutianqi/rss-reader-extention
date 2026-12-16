(function (root) {
  function lib() {
    return root.RSSLib || {};
  }

  function buildBackup(feeds, articles, now, deleted) {
    return {
      version: 1,
      exportedAt: now || Date.now(),
      feeds: feeds || [],
      articles: articles || {},
      deleted: deleted || {}
    };
  }

  function mergeBackup(currentFeeds, currentArticles, backup, currentDeleted) {
    const feeds = (currentFeeds || []).map(f => Object.assign({}, f));
    const articles = {};
    for (const k of Object.keys(currentArticles || {})) {
      articles[k] = (currentArticles[k] || []).map(a => Object.assign({}, a));
    }
    const deleted = {};
    for (const k of Object.keys(currentDeleted || {})) {
      deleted[k] = (currentDeleted[k] || []).slice();
    }

    const bFeeds = (backup && backup.feeds) || [];
    const bArticles = (backup && backup.articles) || {};
    const bDeleted = (backup && backup.deleted) || {};

    const byUrl = new Map();
    for (const f of feeds) {
      byUrl.set(lib().normalizeUrl ? lib().normalizeUrl(f.url) : String(f.url).trim().toLowerCase(), f);
    }

    let addedFeeds = 0;
    const idMap = {};

    for (const bf of bFeeds) {
      const key = lib().normalizeUrl ? lib().normalizeUrl(bf.url) : String(bf.url).trim().toLowerCase();
      const existing = byUrl.get(key);
      if (existing) {
        idMap[bf.id] = existing.id;
      } else {
        let newId = bf.id;
        if (!newId || feeds.some(f => f.id === newId)) {
          newId = (lib().makeFeedHash ? lib().makeFeedHash(bf.url) : 'feed') + '-' + Date.now().toString(36) + '-' + addedFeeds;
        }
        const nf = Object.assign({ description: '', lastFetched: 0, error: null }, bf, { id: newId });
        feeds.push(nf);
        byUrl.set(key, nf);
        idMap[bf.id] = newId;
        addedFeeds++;
      }
    }

    for (const oldFeedId of Object.keys(bArticles)) {
      const targetFeedId = idMap[oldFeedId] || oldFeedId;
      const targetList = articles[targetFeedId] || (articles[targetFeedId] = []);
      const readById = new Map();
      for (const a of targetList) readById.set(a.id, a);
      for (const ba of bArticles[oldFeedId] || []) {
        if (ba && ba.id == null) continue;
        const existing = readById.get(ba.id);
        if (existing) {
          existing.read = !!ba.read;
          existing.starred = !!ba.starred;
        } else {
          const copy = Object.assign({}, ba, { read: !!ba.read, starred: !!ba.starred });
          targetList.push(copy);
          readById.set(copy.id, copy);
        }
      }
    }

    for (const oldFeedId of Object.keys(bDeleted)) {
      const targetFeedId = idMap[oldFeedId] || oldFeedId;
      const list = deleted[targetFeedId] || (deleted[targetFeedId] = []);
      const seen = new Set(list);
      for (const id of bDeleted[oldFeedId] || []) {
        if (id != null && !seen.has(id)) { list.push(id); seen.add(id); }
      }
    }

    for (const feedId of Object.keys(deleted)) {
      const delSet = new Set(deleted[feedId]);
      if (articles[feedId]) {
        articles[feedId] = articles[feedId].filter(a => !delSet.has(a.id));
      }
      deleted[feedId] = deleted[feedId].slice(-2000);
    }

    return { feeds, articles, deleted, addedFeeds };
  }

  const exported = { buildBackup, mergeBackup };
  root.RSSLib = Object.assign(root.RSSLib || {}, exported);
  if (typeof module !== 'undefined' && module.exports) module.exports.RSSLib = root.RSSLib;
})(typeof globalThis !== 'undefined' ? globalThis : this);
