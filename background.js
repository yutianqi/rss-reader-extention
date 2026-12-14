importScripts('lib/id.js', 'lib/parser.js', 'lib/merge.js', 'lib/validate.js', 'lib/discover.js', 'lib/store.js', 'lib/debounce.js', 'lib/pool.js', 'lib/article.js');

const REFRESH_MIN = 10;
const RETENTION = 200;
const FETCH_TIMEOUT_MS = 30000;
const REFRESH_CONCURRENCY = 5;
const ALARM_NAME = 'refresh';
const MENU_OPEN = 'open-reader';
const MENU_MANAGE = 'manage';
const MENU_DISCOVER = 'discover';

function getStorage(keys) {
  return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}

function setStorage(obj) {
  return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
}

function resolveIcon(rawIcon, feedUrl) {
  try {
    if (rawIcon) return new URL(rawIcon, feedUrl).href;
    return new URL('/favicon.ico', feedUrl).href;
  } catch (e) {
    return '';
  }
}

function fetchWithTimeout(url, options) {
  const opts = Object.assign({}, options);
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    opts.signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
    return fetch(url, opts);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  opts.signal = controller.signal;
  return fetch(url, opts).finally(() => clearTimeout(timer));
}

async function fetchFeed(feed) {
  const res = await fetchWithTimeout(feed.url, { cache: 'no-store' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const text = await res.text();
  if (!text || !text.trim()) throw new Error('响应为空');
  try {
    const parsed = RSSLib.parseFeed(text, Date.now());
    parsed.icon = resolveIcon(parsed.icon, feed.url);
    return parsed;
  } catch (e) {
    if (e && e.message === 'not_feed') {
      const head = text.slice(0, 120).replace(/\s+/g, ' ').trim();
      throw new Error('不是有效的 RSS/Atom（响应开头：' + head + '）');
    }
    throw e;
  }
}

const UNREAD_SUMMARY_KEY = 'unreadSummary';

function applyBadge(summary) {
  const count = RSSLib.totalUnread(summary);
  chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' });
  chrome.action.setBadgeBackgroundColor({ color: '#e6781e' });
}

async function updateBadge() {
  const data = await getStorage([UNREAD_SUMMARY_KEY]);
  let summary = data[UNREAD_SUMMARY_KEY];
  if (!summary || typeof summary !== 'object') {
    summary = RSSLib.summarizeUnread(await RSSLib.loadArticles());
    await setStorage({ [UNREAD_SUMMARY_KEY]: summary });
  }
  applyBadge(summary);
}

let pendingChanges = null;

async function flushBadgeChanges() {
  const changes = pendingChanges;
  pendingChanges = null;
  if (!changes) return;
  const data = await getStorage([UNREAD_SUMMARY_KEY]);
  let summary = data[UNREAD_SUMMARY_KEY];
  if (!summary || typeof summary !== 'object') {
    summary = RSSLib.summarizeUnread(await RSSLib.loadArticles());
  }
  summary = RSSLib.summaryFromChanges(summary, changes);
  await setStorage({ [UNREAD_SUMMARY_KEY]: summary });
  applyBadge(summary);
}

const flushBadgeChangesDebounced = RSSLib.debounce(flushBadgeChanges, 400);

function onArticlesChanged(changes) {
  let touched = false;
  const pending = pendingChanges || {};
  for (const key of Object.keys(changes)) {
    if (key === 'articles' || RSSLib.isFeedKey(key)) {
      pending[key] = changes[key];
      touched = true;
    }
  }
  if (!touched) return;
  pendingChanges = pending;
  flushBadgeChangesDebounced();
}

let refreshing = false;

async function refreshAll() {
  if (refreshing) return;
  refreshing = true;
  try {
    await refreshAllInner();
  } finally {
    refreshing = false;
  }
}

async function refreshAllInner() {
  const data = await getStorage(['feeds']);
  const feeds = data.feeds || [];
  const activeFeeds = feeds.filter(f => f.enabled !== false);

  const computed = {};
  const descriptions = {};
  const icons = {};
  const siteUrls = {};
  const results = await RSSLib.runPool(
    activeFeeds,
    async (feed) => {
      const parsed = await fetchFeed(feed);
      return { id: feed.id, articles: parsed.articles, description: parsed.description, icon: parsed.icon, siteUrl: parsed.siteUrl };
    },
    REFRESH_CONCURRENCY
  );

  const feedUpdates = new Map();
  results.forEach((r, i) => {
    const feed = activeFeeds[i];
    if (r.status === 'fulfilled') {
      computed[r.value.id] = r.value.articles;
      descriptions[r.value.id] = r.value.description;
      icons[r.value.id] = r.value.icon;
      siteUrls[r.value.id] = r.value.siteUrl;
      feedUpdates.set(feed.id, { error: null });
    } else {
      const msg = r.reason && r.reason.message ? r.reason.message : String(r.reason);
      feedUpdates.set(feed.id, { error: msg });
    }
  });

  const latest = await getStorage(['feeds', 'deleted']);
  const latestArticles = await RSSLib.loadArticles();
  const latestFeeds = latest.feeds || feeds;
  const deleted = latest.deleted || {};

  const currentIds = new Set(latestFeeds.map(f => f.id));
  const changedArticles = {};
  for (const feedId of Object.keys(computed)) {
    if (!currentIds.has(feedId)) continue;
    const existing = latestArticles[feedId] || [];
    const delSet = new Set(deleted[feedId] || []);
    changedArticles[feedId] = RSSLib.mergeArticles(existing, computed[feedId], RETENTION, delSet);
  }

  const nextFeeds = latestFeeds.map((f) => {
    const upd = feedUpdates.get(f.id);
    if (!upd) return f;
    return {
      id: f.id,
      name: f.name,
      url: f.url,
      enabled: f.enabled !== false,
      description: descriptions[f.id] != null ? descriptions[f.id] : (f.description || ''),
      icon: icons[f.id] != null ? icons[f.id] : (f.icon || ''),
      siteUrl: siteUrls[f.id] != null ? siteUrls[f.id] : (f.siteUrl || ''),
      lastFetched: upd.error == null ? Date.now() : f.lastFetched,
      error: upd.error
    };
  });

  await setStorage({ feeds: nextFeeds });
  if (Object.keys(changedArticles).length) await RSSLib.saveArticlesBatched(changedArticles);
}

async function addFeeds(lines) {
  const parsed = RSSLib.parseSubscriptionLines(lines);
  const data = await getStorage(['feeds']);
  const feeds = data.feeds || [];
  const existingUrls = new Set(feeds.map(f => RSSLib.makeFeedHash(f.url)));

  let successCount = 0;
  let skippedCount = 0;
  const failures = [];
  const newArticles = {};

  for (const item of parsed.ok) {
    const hash = RSSLib.makeFeedHash(item.url);
    if (existingUrls.has(hash)) {
      skippedCount++;
      continue;
    }
    const id = RSSLib.makeFeedHash(item.url) + '-' + Date.now().toString(36);
    try {
      const parsedFeed = await fetchFeed({ url: item.url });
      feeds.push({
        id,
        name: item.name || parsedFeed.title || item.url,
        url: item.url,
        enabled: true,
        description: parsedFeed.description || '',
        icon: parsedFeed.icon || '',
        siteUrl: parsedFeed.siteUrl || '',
        lastFetched: Date.now(),
        error: null
      });
      newArticles[id] = RSSLib.mergeArticles([], parsedFeed.articles, RETENTION);
      existingUrls.add(hash);
      successCount++;
    } catch (e) {
      failures.push({ name: item.name, url: item.url, reason: (e && e.message) || '抓取失败' });
    }
  }

  for (const inv of parsed.invalid) {
    failures.push({ name: '', url: inv.raw, reason: inv.reason });
  }

  if (Object.keys(newArticles).length) await RSSLib.saveArticles(newArticles);
  await setStorage({ feeds });
  return { successCount, skippedCount, failures };
}

async function refreshFeed(feedId) {
  const data = await getStorage(['feeds']);
  const feeds = data.feeds || [];
  const feed = feeds.find(f => f.id === feedId);
  if (!feed) return { ok: false, error: '订阅不存在' };

  try {
    const parsed = await fetchFeed(feed);
    const latest = await getStorage(['feeds', 'deleted']);
    const latestFeeds = latest.feeds || feeds;
    const deleted = latest.deleted || {};
    const idx = latestFeeds.findIndex(f => f.id === feedId);
    if (idx === -1) return { ok: false, error: '订阅已删除' };

    const latestArticles = await RSSLib.loadArticles();
    const delSet = new Set(deleted[feedId] || []);
    const merged = RSSLib.mergeArticles(latestArticles[feedId] || [], parsed.articles, RETENTION, delSet);
    latestFeeds[idx] = Object.assign({}, latestFeeds[idx], {
      description: parsed.description || latestFeeds[idx].description || '',
      icon: parsed.icon || latestFeeds[idx].icon || '',
      siteUrl: parsed.siteUrl || latestFeeds[idx].siteUrl || '',
      lastFetched: Date.now(),
      error: null
    });
    await RSSLib.saveArticles({ [feedId]: merged });
    await setStorage({ feeds: latestFeeds });
    return { ok: true };
  } catch (e) {
    const msg = (e && e.message) || '抓取失败';
    const latest = await getStorage(['feeds']);
    const latestFeeds = latest.feeds || feeds;
    const idx = latestFeeds.findIndex(f => f.id === feedId);
    if (idx !== -1) {
      latestFeeds[idx] = Object.assign({}, latestFeeds[idx], { error: msg });
      await setStorage({ feeds: latestFeeds });
    }
    return { ok: false, error: msg };
  }
}

function ensureInfrastructure() {
  chrome.alarms.get(ALARM_NAME, (a) => {
    if (!a) chrome.alarms.create(ALARM_NAME, { periodInMinutes: REFRESH_MIN });
  });
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create(
      { id: MENU_OPEN, title: '打开Reader', contexts: ['action'] },
      () => void chrome.runtime.lastError
    );
    chrome.contextMenus.create(
      { id: MENU_MANAGE, title: '订阅管理', contexts: ['action'] },
      () => void chrome.runtime.lastError
    );
    chrome.contextMenus.create(
      { id: MENU_DISCOVER, title: '发现RSS', contexts: ['action'] },
      () => void chrome.runtime.lastError
    );
  });
}

const STORE_MIGRATION_VERSION = 2;

async function migrateOnce() {
  const meta = await getStorage(['storeVersion']);
  if ((meta.storeVersion || 0) >= STORE_MIGRATION_VERSION) return;

  const articles = await RSSLib.loadArticles();
  const patch = {};
  for (const feedId of Object.keys(articles)) {
    const list = articles[feedId] || [];
    let changed = false;
    for (const a of list) {
      if (typeof a.summary === 'string' && a.summary.length > 400) {
        a.summary = a.summary.slice(0, 400);
        changed = true;
      }
    }
    if (changed) patch[feedId] = list;
  }
  if (Object.keys(patch).length) {
    try { await RSSLib.saveArticlesBatched(patch); } catch (e) { /* best effort */ }
  }

  const data = await getStorage(['deleted']);
  const deleted = data.deleted || {};
  let changedDel = false;
  for (const feedId of Object.keys(deleted)) {
    const list = deleted[feedId] || [];
    if (list.length > 2000) { deleted[feedId] = list.slice(-2000); changedDel = true; }
  }
  if (changedDel) {
    try { await setStorage({ deleted }); } catch (e) { /* best effort */ }
  }

  try { await setStorage({ storeVersion: STORE_MIGRATION_VERSION }); } catch (e) { /* best effort */ }
}

chrome.runtime.onInstalled.addListener(() => {
  ensureInfrastructure();
  migrateOnce().then(refreshAll);
});

chrome.runtime.onStartup.addListener(() => {
  ensureInfrastructure();
  migrateOnce().then(updateBadge);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  onArticlesChanged(changes);
});

updateBadge();

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) refreshAll();
});

async function getActiveTabHtml(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => document.documentElement.outerHTML
    });
    if (results && results[0] && results[0].result) return results[0].result;
  } catch (e) {
    // fall through to fetch
  }
  return null;
}

async function discoverInTab(tab) {
  let html = await getActiveTabHtml(tab.id);
  if (!html && tab.url && /^https?:/i.test(tab.url)) {
    try {
      const res = await fetch(tab.url, { credentials: 'include' });
      if (res.ok) html = await res.text();
    } catch (e) {
      html = null;
    }
  }
  const candidates = RSSLib.parseFeedLinks(html || '', tab.url || undefined);
  const existing = await getStorage(['feeds']);
  const existingUrlSet = new Set((existing.feeds || []).map(f => RSSLib.makeFeedHash(f.url)));

  const found = [];
  await Promise.all(candidates.map(async (url) => {
    let title = '';
    let ok = false;
    try {
      const parsed = await fetchFeed({ url });
      title = parsed.title || '';
      ok = true;
    } catch (e) {
      ok = false;
    }
    if (!ok) return;
    found.push({ url, title, alreadySubscribed: existingUrlSet.has(RSSLib.makeFeedHash(url)) });
  }));

  await setStorage({ discovered: { pageUrl: tab.url || '', items: found, at: Date.now() } });
  await chrome.tabs.create({ url: chrome.runtime.getURL('reader.html') + '#feeds' });
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_OPEN) {
    chrome.tabs.create({ url: chrome.runtime.getURL('reader.html') });
  } else if (info.menuItemId === MENU_MANAGE) {
    chrome.tabs.create({ url: chrome.runtime.getURL('reader.html') + '#feeds' });
  } else if (info.menuItemId === MENU_DISCOVER) {
    (async () => {
      let activeTab = tab;
      if (!activeTab) {
        const t = await chrome.tabs.query({ active: true, currentWindow: true });
        activeTab = t[0];
      }
      if (activeTab) await discoverInTab(activeTab);
    })();
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'addFeeds') {
    addFeeds(msg.lines || '').then(sendResponse).catch((e) => {
      sendResponse({ successCount: 0, skippedCount: 0, failures: [{ name: '', url: '', reason: String(e) }] });
    });
    return true;
  }
  if (msg && msg.type === 'refreshFeed') {
    refreshFeed(msg.feedId).then(sendResponse).catch((e) => {
      sendResponse({ ok: false, error: String(e) });
    });
    return true;
  }
  return false;
});
