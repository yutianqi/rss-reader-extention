const PAGE_SIZE = 20;

const state = {
  feeds: [],
  articles: {},
  selectedFeedId: null,
  renderedCount: PAGE_SIZE,
  searchQuery: '',
  feedSearchQuery: '',
  currentSorted: [],
  starredSorted: [],
  renderedStarred: PAGE_SIZE,
  selfChangeSkips: 0
};

function getStorage(keys) {
  return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}

function setStorage(obj) {
  return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
}

function setStorageSelf(obj) {
  if (obj && (('feeds' in obj) || ('articles' in obj))) {
    state.selfChangeSkips++;
  }
  return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
}

function saveArticlesSelf(partialMap) {
  state.selfChangeSkips++;
  return RSSLib.saveArticles(partialMap);
}

function saveFeedArticlesSelf(feedId, list) {
  state.selfChangeSkips++;
  return RSSLib.saveFeedArticles(feedId, list);
}

function removeArticleKeysSelf(feedIds) {
  if (feedIds && feedIds.length) state.selfChangeSkips += feedIds.length;
  return RSSLib.removeArticleKeys(feedIds);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function unreadCount(feedId) {
  return RSSLib.countUnread(state.articles[feedId]);
}

function sortedArticles(feedId) {
  return (state.articles[feedId] || []).slice().sort((a, b) => (b.pubDate || 0) - (a.pubDate || 0));
}

function collectStarred() {
  const names = {};
  for (const f of state.feeds) names[f.id] = f.name;
  return RSSLib.collectStarredFromMap(state.articles, names);
}

function latestPubDate(feedId) {  const list = state.articles[feedId] || [];
  let max = 0;
  for (const a of list) {
    if ((a.pubDate || 0) > max) max = a.pubDate || 0;
  }
  return max;
}

const channelRows = new Map();

function iconFor(feed) {
  if (feed.icon) return feed.icon;
  try { return new URL('/favicon.ico', feed.url).href; } catch (e) { return ''; }
}

function getChannelRow(feed) {
  let entry = channelRows.get(feed.id);
  if (entry) return entry;

  const row = el('div', 'channel');
  const left = el('span', 'channel-left');
  const icon = document.createElement('img');
  icon.className = 'channel-icon';
  icon.addEventListener('error', () => { icon.style.visibility = 'hidden'; });
  left.appendChild(icon);
  const nameEl = el('span', 'channel-name', feed.name);
  left.appendChild(nameEl);
  row.appendChild(left);
  const badge = el('span', 'badge', '');
  row.appendChild(badge);
  row.addEventListener('click', () => {
    state.selectedFeedId = feed.id;
    state.renderedCount = PAGE_SIZE;
    renderChannels();
    renderArticles();
  });

  entry = { row, icon, nameEl, badge, iconSrc: null, feedRef: feed };
  channelRows.set(feed.id, entry);
  return entry;
}

function renderChannels() {
  const box = document.getElementById('channels');
  if (!state.feeds.length) {
    box.textContent = '';
    box.appendChild(el('div', 'list-empty', '还没有订阅'));
    return;
  }
  const q = state.searchQuery.trim().toLowerCase();
  const base = q ? state.feeds.filter(f => (f.name || '').toLowerCase().includes(q)) : state.feeds.slice();
  const feeds = base.sort((a, b) => latestPubDate(b.id) - latestPubDate(a.id));
  if (!feeds.length) {
    box.textContent = '';
    box.appendChild(el('div', 'list-empty', '无匹配频道'));
    return;
  }

  const emptyEl = box.querySelector('.list-empty');
  if (emptyEl) emptyEl.remove();

  const validIds = new Set(state.feeds.map(f => f.id));
  for (const id of Array.from(channelRows.keys())) {
    if (!validIds.has(id)) {
      const e = channelRows.get(id);
      if (e && e.row.parentNode) e.row.parentNode.removeChild(e.row);
      channelRows.delete(id);
    }
  }

  for (const feed of feeds) {
    const entry = getChannelRow(feed);
    entry.feedRef = feed;
    entry.row.classList.toggle('active', feed.id === state.selectedFeedId);
    entry.nameEl.textContent = feed.name;
    const count = unreadCount(feed.id);
    entry.badge.textContent = String(count);
    entry.badge.className = 'badge' + (count ? '' : ' zero');
    const src = iconFor(feed);
    if (src && entry.iconSrc !== src) {
      entry.iconSrc = src;
      entry.icon.style.visibility = '';
      entry.icon.src = src;
    }
    box.appendChild(entry.row);
  }
}

function renderArticleItem(article) {
  const item = el('div', 'article' + (article.read ? ' read' : ''));

  const titleRow = el('div', 'article-title-row');
  titleRow.appendChild(el('span', 'article-title', article.title || '(无标题)'));

  const toggleBtn = article.read
    ? el('button', 'article-toggle unread', '标为未读')
    : el('button', 'article-toggle read', '标为已读');
  toggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleArticleRead(article.id, !article.read);
  });
  titleRow.appendChild(toggleBtn);

  const starBtn = el('button', 'article-star' + (article.starred ? ' starred' : ''), article.starred ? '★' : '☆');
  starBtn.title = article.starred ? '取消收藏' : '收藏';
  starBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleStar(state.selectedFeedId, article.id);
  });
  titleRow.appendChild(starBtn);

  const delBtn = el('button', 'article-delete', '删除');
  delBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    deleteArticle(article.id);
  });
  titleRow.appendChild(delBtn);
  item.appendChild(titleRow);

  if (article.pubDate) {
    const d = new Date(article.pubDate);
    item.appendChild(el('div', 'article-date', d.toLocaleString()));
  }
  if (article.summary) {
    item.appendChild(el('div', 'article-summary', article.summary));
  }
  item.addEventListener('click', () => openArticle(article, item));
  return item;
}

async function toggleArticleRead(articleId, read) {
  const feedId = state.selectedFeedId;
  if (!feedId) return;
  const list = await RSSLib.loadFeedArticles(feedId);
  const target = list.find(x => x.id === articleId);
  if (!target) return;
  const next = RSSLib.patchArticle(list, articleId, { read });
  state.articles[feedId] = next;
  await saveFeedArticlesSelf(feedId, next);
  renderChannels();
  renderChannelHeader();
  renderArticles();
}

async function deleteArticle(articleId) {
  const feedId = state.selectedFeedId;
  if (!feedId) return;
  const data = await getStorage(['deleted']);
  const deleted = data.deleted || {};
  const list = await RSSLib.loadFeedArticles(feedId);
  if (!list.some(x => x.id === articleId)) return;
  const next = RSSLib.removeArticle(list, articleId);

  const delList = deleted[feedId] || [];
  if (!delList.includes(articleId)) delList.push(articleId);
  deleted[feedId] = delList.slice(-2000);

  state.articles[feedId] = next;
  await saveFeedArticlesSelf(feedId, next);
  await setStorageSelf({ deleted });
  renderChannels();
  renderArticles();
}

async function toggleStar(feedId, articleId) {
  if (!feedId) return;
  const list = await RSSLib.loadFeedArticles(feedId);
  const target = list.find(x => x.id === articleId);
  if (!target) return;
  const next = RSSLib.patchArticle(list, articleId, { starred: !target.starred });
  state.articles[feedId] = next;
  await saveFeedArticlesSelf(feedId, next);
  renderChannels();
  if (state.selectedFeedId === feedId) renderArticles();
  renderStarred();
}

function renderChannelHeader() {
  const box = document.getElementById('channel-header');
  box.textContent = '';
  const feed = state.feeds.find(f => f.id === state.selectedFeedId);
  if (!feed) {
    box.classList.remove('visible');
    return;
  }
  box.classList.add('visible');

  const info = el('div', 'channel-info');
  const nameEl = el('div', 'channel-info-name', feed.name);
  const siteUrl = feed.siteUrl || (() => {
    try { return new URL(feed.url).origin + '/'; } catch (e) { return ''; }
  })();
  if (siteUrl) {
    nameEl.classList.add('clickable');
    nameEl.title = '打开站点主页';
    nameEl.addEventListener('click', () => chrome.tabs.create({ url: siteUrl }));
  }
  info.appendChild(nameEl);
  if (feed.description) {
    info.appendChild(el('div', 'channel-info-desc', feed.description));
  }
  const rssEl = el('div', 'channel-info-rss');
  const rssLink = el('a', 'channel-info-rss-link', feed.url);
  rssLink.href = feed.url;
  rssLink.target = '_blank';
  rssEl.appendChild(el('span', '', 'RSS：'));
  rssEl.appendChild(rssLink);
  info.appendChild(rssEl);

  const metaParts = [];
  if (feed.lastFetched) {
    metaParts.push('最近刷新：' + new Date(feed.lastFetched).toLocaleString());
  } else {
    metaParts.push('尚未刷新');
  }
  const meta = el('div', 'channel-info-meta');
  if (feed.error) {
    meta.appendChild(el('span', 'refresh-failed', '刷新失败：' + feed.error));
  } else if (feed.lastFetched) {
    meta.appendChild(el('span', 'refresh-ok', '刷新成功'));
  }
  if (metaParts.length) {
    meta.appendChild(el('span', 'refresh-time', metaParts.join('　')));
  }
  info.appendChild(meta);

  const actions = el('div', 'channel-actions');
  const refreshBtn = el('button', 'header-btn', '立即刷新');
  refreshBtn.addEventListener('click', () => refreshCurrentFeed(refreshBtn));

  const markAllBtn = el('button', 'header-btn', '全部已读');
  markAllBtn.addEventListener('click', () => markAllRead());

  actions.appendChild(refreshBtn);
  actions.appendChild(markAllBtn);

  box.appendChild(info);
  box.appendChild(actions);
}

async function refreshCurrentFeed(btn) {
  const feedId = state.selectedFeedId;
  if (!feedId) return;
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = '刷新中…';
  await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'refreshFeed', feedId }, () => {
      void chrome.runtime.lastError;
      resolve();
    });
  });
  btn.disabled = false;
  btn.textContent = orig;
  await reload();
}

async function markAllRead() {
  const feedId = state.selectedFeedId;
  if (!feedId) return;
  const list = await RSSLib.loadFeedArticles(feedId);
  const next = list.map(a => Object.assign({}, a, { read: true }));
  state.articles[feedId] = next;
  await saveFeedArticlesSelf(feedId, next);
  renderChannels();
  renderChannelHeader();
  renderArticles();
}

function ensureLoadMore() {
  const box = document.getElementById('articles');
  const existing = document.getElementById('load-more');
  if (state.renderedCount < state.currentSorted.length) {
    if (!existing) {
      const more = el('div', 'list-empty', '滚动加载更多...');
      more.id = 'load-more';
      box.appendChild(more);
    }
  } else if (existing) {
    existing.remove();
  }
}

function appendArticleRange(from, to) {
  const box = document.getElementById('articles');
  const more = document.getElementById('load-more');
  const frag = document.createDocumentFragment();
  for (let i = from; i < to; i++) frag.appendChild(renderArticleItem(state.currentSorted[i]));
  box.insertBefore(frag, more || null);
}

function renderArticles() {
  const box = document.getElementById('articles');
  box.textContent = '';
  renderChannelHeader();
  state.currentSorted = state.selectedFeedId ? sortedArticles(state.selectedFeedId) : [];
  if (!state.selectedFeedId) {
    box.appendChild(el('div', 'list-empty', '选择左侧频道查看文章'));
    return;
  }
  if (!state.currentSorted.length) {
    box.appendChild(el('div', 'list-empty', '该频道暂无文章'));
    return;
  }
  state.renderedCount = Math.min(state.renderedCount, state.currentSorted.length);
  if (state.renderedCount < PAGE_SIZE) state.renderedCount = Math.min(PAGE_SIZE, state.currentSorted.length);
  appendArticleRange(0, state.renderedCount);
  ensureLoadMore();
  box.onscroll = onArticlesScroll;
}

function onArticlesScroll() {
  const box = document.getElementById('articles');
  if (box.scrollTop + box.clientHeight < box.scrollHeight - 40) return;
  if (state.renderedCount >= state.currentSorted.length) return;
  const from = state.renderedCount;
  const to = Math.min(from + PAGE_SIZE, state.currentSorted.length);
  appendArticleRange(from, to);
  state.renderedCount = to;
  ensureLoadMore();
}

async function openArticle(article, rowEl) {
  if (article.link) chrome.tabs.create({ url: article.link });
  const feedId = state.selectedFeedId;
  if (!feedId) return;
  const list = await RSSLib.loadFeedArticles(feedId);
  const target = list.find(x => x.id === article.id);
  if (target && !target.read) {
    const next = RSSLib.patchArticle(list, article.id, { read: true });
    article.read = true;
    state.articles[feedId] = next;
    await saveFeedArticlesSelf(feedId, next);
    if (rowEl && rowEl.parentNode) rowEl.replaceWith(renderArticleItem(article));
    renderChannels();
  }
}

function renderStarredItem(article) {
  const item = el('div', 'article' + (article.read ? ' read' : ''));

  const titleRow = el('div', 'article-title-row');
  titleRow.appendChild(el('span', 'article-title', article.title || '(无标题)'));

  const unstarBtn = el('button', 'article-star starred', '★');
  unstarBtn.title = '取消收藏';
  unstarBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleStar(article.feedId, article.id);
  });
  titleRow.appendChild(unstarBtn);
  item.appendChild(titleRow);

  const metaLine = [];
  if (article.feedName) metaLine.push(article.feedName);
  if (article.pubDate) metaLine.push(new Date(article.pubDate).toLocaleString());
  if (metaLine.length) item.appendChild(el('div', 'article-date', metaLine.join(' · ')));

  if (article.summary) {
    item.appendChild(el('div', 'article-summary', article.summary));
  }
  item.addEventListener('click', () => chrome.tabs.create({ url: article.link }));
  return item;
}

function appendStarredRange(from, to) {
  const box = document.getElementById('starred');
  if (!box) return;
  const more = document.getElementById('starred-load-more');
  const frag = document.createDocumentFragment();
  for (let i = from; i < to; i++) frag.appendChild(renderStarredItem(state.starredSorted[i]));
  box.insertBefore(frag, more || null);
}

function ensureStarredLoadMore() {
  const box = document.getElementById('starred');
  if (!box) return;
  const existing = document.getElementById('starred-load-more');
  if (state.renderedStarred < state.starredSorted.length) {
    if (!existing) {
      const more = el('div', 'list-empty', '滚动加载更多...');
      more.id = 'starred-load-more';
      box.appendChild(more);
    }
  } else if (existing) {
    existing.remove();
  }
}

function onStarredScroll() {
  const box = document.getElementById('starred');
  if (!box) return;
  if (box.scrollTop + box.clientHeight < box.scrollHeight - 40) return;
  if (state.renderedStarred >= state.starredSorted.length) return;
  const from = state.renderedStarred;
  const to = Math.min(from + PAGE_SIZE, state.starredSorted.length);
  appendStarredRange(from, to);
  state.renderedStarred = to;
  ensureStarredLoadMore();
}

function renderStarred() {
  const box = document.getElementById('starred');
  if (!box) return;
  box.textContent = '';
  state.starredSorted = collectStarred();
  if (!state.starredSorted.length) {
    box.appendChild(el('div', 'list-empty', '还没有收藏的文章'));
    return;
  }
  state.renderedStarred = Math.min(state.renderedStarred || PAGE_SIZE, state.starredSorted.length);
  if (state.renderedStarred < PAGE_SIZE) state.renderedStarred = Math.min(PAGE_SIZE, state.starredSorted.length);
  appendStarredRange(0, state.renderedStarred);
  ensureStarredLoadMore();
  box.onscroll = onStarredScroll;
}

async function reload() {
  const data = await getStorage(['feeds']);
  state.feeds = data.feeds || [];
  state.articles = await RSSLib.loadArticles();
  if (state.selectedFeedId && !state.feeds.find(f => f.id === state.selectedFeedId)) {
    state.selectedFeedId = null;
  }
  if (!state.selectedFeedId && state.feeds.length) {
    state.selectedFeedId = state.feeds[0].id;
  }
  renderChannels();
  renderArticles();
  renderStarred();
  renderFeedList();
}

const reloadDebounced = RSSLib.debounce(reload, 400);

function renderImportResult(resp) {
  const box = document.getElementById('import-result');
  box.textContent = '';
  const summary = el('div', 'ok', `成功 ${resp.successCount} 条`);
  box.appendChild(summary);
  if (resp.skippedCount) {
    box.appendChild(el('div', 'warn', `已存在跳过 ${resp.skippedCount} 条`));
  }
  if (resp.failures && resp.failures.length) {
    box.appendChild(el('div', 'err', `失败 ${resp.failures.length} 条：`));
    const ul = el('ul');
    for (const f of resp.failures) {
      ul.appendChild(el('li', 'err', `${f.name ? f.name + ' ' : ''}${f.url} — ${f.reason}`));
    }
    box.appendChild(ul);
  }
}

function importSubscriptions() {
  const text = document.getElementById('bulk').value;
  const box = document.getElementById('import-result');
  box.textContent = '导入中...';
  chrome.runtime.sendMessage({ type: 'addFeeds', lines: text }, (resp) => {
    if (chrome.runtime.lastError || !resp) {
      box.textContent = '导入失败：' + (chrome.runtime.lastError ? chrome.runtime.lastError.message : '未知错误');
      return;
    }
    renderImportResult(resp);
    if (resp.successCount > 0) document.getElementById('bulk').value = '';
    reload();
  });
}

async function renderDiscover() {
  const section = document.getElementById('discover-section');
  if (!section) return;
  const data = await getStorage(['discovered']);
  const disc = data.discovered;
  const list = document.getElementById('discover-list');
  const pageEl = document.getElementById('discover-page');
  list.textContent = '';
  if (!disc || !disc.items || !disc.items.length) {
    section.hidden = true;
    return;
  }

  const subscribedHashes = new Set(state.feeds.map(f => RSSLib.makeFeedHash(f.url)));
  const items = disc.items.map(it => Object.assign({}, it, {
    alreadySubscribed: it.alreadySubscribed || subscribedHashes.has(RSSLib.makeFeedHash(it.url))
  }));

  if (items.every(it => it.alreadySubscribed)) {
    section.hidden = true;
    return;
  }

  section.hidden = false;
  pageEl.textContent = disc.pageUrl ? '来自页面：' + disc.pageUrl : '';

  const clearBtn = el('button', 'discover-clear', '清除');
  clearBtn.addEventListener('click', async () => {
    await setStorage({ discovered: { pageUrl: '', items: [], at: 0 } });
    renderDiscover();
  });
  const headRow = el('div', 'discover-head');
  headRow.appendChild(el('span', 'discover-head-title', '发现的 RSS'));
  headRow.appendChild(clearBtn);
  list.appendChild(headRow);

  items.forEach((item) => {
    const row = el('div', 'discover-row');
    const name = document.createElement('input');
    name.value = item.title || '';
    name.placeholder = '名称';
    const url = el('span', 'discover-url', item.url);
    url.title = item.url;

    if (item.alreadySubscribed) {
      row.appendChild(name);
      row.appendChild(url);
      row.appendChild(el('span', 'discover-added', '已订阅'));
    } else {
      const add = el('button', 'primary', '添加');
      add.addEventListener('click', () => {
        const nm = name.value.trim() || item.title || item.url;
        add.disabled = true;
        chrome.runtime.sendMessage({ type: 'addFeeds', lines: `${nm}###${item.url}` }, (resp) => {
          void chrome.runtime.lastError;
          add.textContent = '已添加';
          add.disabled = true;
          reload().then(renderDiscover);
        });
      });
      row.appendChild(name);
      row.appendChild(url);
      row.appendChild(add);
    }
    list.appendChild(row);
  });
}

function renderFeedList() {
  const box = document.getElementById('feed-list');
  box.textContent = '';
  if (!state.feeds.length) {
    box.appendChild(el('div', 'list-empty', '还没有订阅'));
    return;
  }
  const q = (state.feedSearchQuery || '').trim().toLowerCase();
  const feeds = q
    ? state.feeds.filter(f => (f.name || '').toLowerCase().includes(q) || (f.url || '').toLowerCase().includes(q))
    : state.feeds;
  if (!feeds.length) {
    box.appendChild(el('div', 'list-empty', '无匹配订阅'));
    return;
  }
  for (const feed of feeds) {
    box.appendChild(renderFeedRow(feed));
  }
}

const renderFeedListDebounced = RSSLib.debounce(renderFeedList, 150);

function renderFeedRow(feed) {
  const row = el('div', 'feed-row');

  const enabled = feed.enabled !== false;
  const toggle = el('label', 'switch' + (enabled ? '' : ' off'));
  toggle.title = enabled ? '已开启自动刷新' : '已关闭自动刷新';
  const toggleInput = document.createElement('input');
  toggleInput.type = 'checkbox';
  toggleInput.checked = enabled;
  const slider = el('span', 'switch-slider');
  toggle.appendChild(toggleInput);
  toggle.appendChild(slider);
  toggleInput.addEventListener('change', () => toggleFeedEnabled(feed.id, toggleInput.checked));

  const nameEl = el('span', 'feed-name', feed.name);
  const urlEl = el('a', 'feed-url', feed.url);
  urlEl.href = feed.url;
  urlEl.target = '_blank';
  urlEl.rel = 'noopener';
  urlEl.title = feed.url;

  const info = el('div', 'feed-info');
  if (!enabled) info.classList.add('disabled');
  info.appendChild(nameEl);
  info.appendChild(urlEl);

  const timeEl = el('span', 'feed-time',
    feed.lastFetched ? new Date(feed.lastFetched).toLocaleString() : '—');

  const statusEl = el('span', 'feed-status');
  if (feed.error) {
    statusEl.classList.add('failed');
    statusEl.textContent = '失败';
    statusEl.title = feed.error;
  } else if (feed.lastFetched) {
    statusEl.classList.add('ok');
    statusEl.textContent = '成功';
  } else {
    statusEl.textContent = '未抓取';
  }

  const actions = el('div', 'feed-actions');
  const editBtn = el('button', '', '编辑');
  editBtn.addEventListener('click', () => startEditFeed(feed, row));
  const refreshBtn = el('button', '', '刷新');
  refreshBtn.addEventListener('click', () => refreshFeedRow(feed.id, refreshBtn));
  const del = el('button', 'danger', '删除');
  del.addEventListener('click', () => deleteFeed(feed.id));
  actions.appendChild(editBtn);
  actions.appendChild(refreshBtn);
  actions.appendChild(del);

  row.appendChild(toggle);
  row.appendChild(info);
  row.appendChild(timeEl);
  row.appendChild(statusEl);
  row.appendChild(actions);
  return row;
}

async function refreshFeedRow(feedId, btn) {
  if (!feedId) return;
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = '刷新中…';
  await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'refreshFeed', feedId }, () => {
      void chrome.runtime.lastError;
      resolve();
    });
  });
  btn.disabled = false;
  btn.textContent = orig;
  await reload();
}

async function toggleFeedEnabled(feedId, enabled) {
  const data = await getStorage(['feeds']);
  const feeds = data.feeds || [];
  const feed = feeds.find(f => f.id === feedId);
  if (!feed) return;
  feed.enabled = enabled;
  state.feeds = feeds;
  await setStorageSelf({ feeds });
  renderChannels();
  renderChannelHeader();
  renderFeedList();
}

function startEditFeed(feed, row) {
  row.textContent = '';
  row.classList.add('editing');

  const nameInput = document.createElement('input');
  nameInput.className = 'feed-edit-name';
  nameInput.value = feed.name;
  nameInput.placeholder = '标题';

  const urlInput = document.createElement('input');
  urlInput.className = 'feed-edit-url';
  urlInput.value = feed.url;
  urlInput.placeholder = 'RSS 地址';

  const fields = el('div', 'feed-edit-fields');
  fields.appendChild(nameInput);
  fields.appendChild(urlInput);

  const actions = el('div', 'feed-actions');
  const saveBtn = el('button', 'primary', '保存');
  const cancelBtn = el('button', '', '取消');

  saveBtn.addEventListener('click', () => {
    saveFeedEdit(feed.id, nameInput.value, urlInput.value, actions);
  });
  cancelBtn.addEventListener('click', () => {
    const fresh = state.feeds.find(f => f.id === feed.id) || feed;
    const newRow = renderFeedRow(fresh);
    row.replaceWith(newRow);
  });

  actions.appendChild(saveBtn);
  actions.appendChild(cancelBtn);
  row.appendChild(fields);
  row.appendChild(actions);
  nameInput.focus();
}

async function saveFeedEdit(feedId, newName, newUrl, actionsEl) {
  const name = String(newName || '').trim();
  const url = String(newUrl || '').trim();
  if (!name) { return showEditError(actionsEl, '标题不能为空'); }
  let parsed;
  try {
    parsed = new URL(url);
  } catch (e) {
    return showEditError(actionsEl, 'RSS 地址无效');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return showEditError(actionsEl, 'RSS 地址必须是 http/https');
  }
  const data = await getStorage(['feeds']);
  const feeds = data.feeds || [];
  const feed = feeds.find(f => f.id === feedId);
  if (!feed) return;
  const urlChanged = feed.url !== url;
  feed.name = name;
  if (urlChanged) {
    feed.url = url;
    feed.error = null;
  }
  await setStorageSelf({ feeds });
  await reload();
  if (urlChanged) {
    chrome.runtime.sendMessage({ type: 'refreshFeed', feedId }, () => { void chrome.runtime.lastError; });
  }
}

function showEditError(container, msg) {
  const old = container.querySelector('.edit-error');
  if (old) old.remove();
  container.insertBefore(el('span', 'edit-error', msg), container.firstChild);
}

async function deleteFeed(feedId) {
  const data = await getStorage(['feeds', 'deleted']);
  const feeds = (data.feeds || []).filter(f => f.id !== feedId);
  const deleted = data.deleted || {};
  delete deleted[feedId];
  await removeArticleKeysSelf([feedId]);
  await setStorageSelf({ feeds, deleted });
  if (state.selectedFeedId === feedId) state.selectedFeedId = null;
  reload();
}

async function exportBackup() {
  const data = await getStorage(['feeds', 'deleted']);
  const articles = await RSSLib.loadArticles();
  const backup = RSSLib.buildBackup(data.feeds || [], articles, Date.now(), data.deleted || {});
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  const a = document.createElement('a');
  a.href = url;
  a.download = `rss-backup-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  const box = document.getElementById('backup-result');
  box.textContent = `已导出 ${(data.feeds || []).length} 个订阅`;
  box.className = 'import-result';
}

async function importBackupFile(file) {
  const box = document.getElementById('backup-result');
  box.textContent = '导入中...';
  box.className = 'import-result';
  let backup;
  try {
    const text = await file.text();
    backup = JSON.parse(text);
  } catch (e) {
    box.textContent = '导入失败：文件不是有效的备份 JSON';
    box.className = 'import-result err';
    return;
  }
  const data = await getStorage(['feeds', 'deleted']);
  const currentArticles = await RSSLib.loadArticles();
  const merged = RSSLib.mergeBackup(data.feeds || [], currentArticles, backup, data.deleted || {});
  await saveArticlesSelf(merged.articles);
  await setStorageSelf({ feeds: merged.feeds, deleted: merged.deleted });
  box.textContent = `导入完成：新增 ${merged.addedFeeds} 个订阅，已按备份恢复已读状态`;
  box.className = 'import-result ok';
  reload();
}

function selectTab(name) {
  const tabs = document.querySelectorAll('.tab');
  let matched = false;
  tabs.forEach((t) => {
    const active = t.dataset.tab === name;
    t.classList.toggle('active', active);
    if (active) matched = true;
  });
  if (!matched) return selectTab('reader');
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById('view-' + name).classList.add('active');
  if (name === 'starred') renderStarred();
  if (name === 'feeds' || name === 'settings') renderFeedList();
  if (name === 'feeds') renderDiscover();
}

function setupTabs() {
  const tabs = document.querySelectorAll('.tab');
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => selectTab(tab.dataset.tab));
  });
}

function setupChannelScrollbar() {
  const box = document.getElementById('channels');
  if (!box) return;
  let timer = null;
  box.addEventListener('scroll', () => {
    box.classList.add('scrolling');
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => box.classList.remove('scrolling'), 600);
  });
}

function init() {
  setupTabs();
  const initial = (location.hash || '').replace('#', '');
  if (initial) selectTab(initial);
  setupChannelScrollbar();
  document.getElementById('channel-search').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderChannels();
  });
  document.getElementById('feed-search').addEventListener('input', (e) => {
    state.feedSearchQuery = e.target.value;
    renderFeedListDebounced();
  });
  document.getElementById('import-btn').addEventListener('click', importSubscriptions);
  document.getElementById('export-btn').addEventListener('click', exportBackup);
  document.getElementById('import-backup-btn').addEventListener('click', () => {
    document.getElementById('import-backup-file').click();
  });
  document.getElementById('import-backup-file').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) importBackupFile(file);
    e.target.value = '';
  });
  chrome.storage.onChanged.addListener((changes) => {
    const touched = Object.keys(changes).some(k => k === 'feeds' || k === 'articles' || RSSLib.isFeedKey(k));
    if (!touched) return;
    if (state.selfChangeSkips > 0) {
      state.selfChangeSkips--;
      return;
    }
    reloadDebounced();
  });
  reload();
}

init();
