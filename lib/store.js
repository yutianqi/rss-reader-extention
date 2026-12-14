(function (root) {
  const PREFIX = 'articles:';

  function feedKey(feedId) {
    return PREFIX + feedId;
  }

  function isFeedKey(key) {
    return typeof key === 'string' && key.indexOf(PREFIX) === 0;
  }

  function feedIdFromKey(key) {
    return key.slice(PREFIX.length);
  }

  function parseArticleMap(storageObj) {
    const map = {};
    const obj = storageObj || {};
    if (obj.articles && typeof obj.articles === 'object') {
      for (const id of Object.keys(obj.articles)) {
        map[id] = obj.articles[id];
      }
    }
    for (const key of Object.keys(obj)) {
      if (isFeedKey(key)) {
        map[feedIdFromKey(key)] = obj[key];
      }
    }
    return map;
  }

  function toStorageObject(partialMap) {
    const out = {};
    for (const id of Object.keys(partialMap || {})) {
      out[feedKey(id)] = partialMap[id];
    }
    return out;
  }

  function feedFromStorage(storageObj, feedId) {
    const obj = storageObj || {};
    const key = feedKey(feedId);
    if (Array.isArray(obj[key])) return obj[key];
    if (obj.articles && typeof obj.articles === 'object' && Array.isArray(obj.articles[feedId])) {
      return obj.articles[feedId];
    }
    return [];
  }

  const exported = { feedKey, isFeedKey, feedIdFromKey, parseArticleMap, toStorageObject, feedFromStorage };

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    exported.loadArticles = function () {
      return new Promise((resolve) => {
        chrome.storage.local.get(null, (all) => resolve(parseArticleMap(all)));
      });
    };
    exported.saveArticles = function (partialMap) {
      const obj = toStorageObject(partialMap);
      return new Promise((resolve) => {
        chrome.storage.local.set(obj, () => {
          chrome.storage.local.remove('articles', () => resolve());
        });
      });
    };
    exported.removeArticleKeys = function (feedIds) {
      const keys = (feedIds || []).map(feedKey);
      if (!keys.length) return Promise.resolve();
      return new Promise((resolve) => chrome.storage.local.remove(keys, resolve));
    };

    exported.loadFeedArticles = function (feedId) {
      return new Promise((resolve) => {
        chrome.storage.local.get([feedKey(feedId), 'articles'], (obj) => resolve(feedFromStorage(obj, feedId)));
      });
    };

    exported.saveFeedArticles = function (feedId, list) {
      return new Promise((resolve) => {
        chrome.storage.local.set({ [feedKey(feedId)]: list }, () => resolve());
      });
    };

    exported.saveArticlesBatched = async function (partialMap) {
      const failed = [];
      const ids = Object.keys(partialMap || {});
      for (const id of ids) {
        try {
          await new Promise((resolve, reject) => {
            chrome.storage.local.set({ [feedKey(id)]: partialMap[id] }, () => {
              if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
              else resolve();
            });
          });
        } catch (e) {
          failed.push(id);
        }
      }
      try {
        await new Promise((resolve) => chrome.storage.local.remove('articles', () => resolve()));
      } catch (e) { /* ignore */ }
      return { failed };
    };
  }

  root.RSSLib = Object.assign(root.RSSLib || {}, exported);
  if (typeof module !== 'undefined' && module.exports) module.exports.RSSLib = root.RSSLib;
})(typeof globalThis !== 'undefined' ? globalThis : this);
