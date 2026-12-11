function getStorage(keys) {
  return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}

function setStorage(obj) {
  return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
}

function formatDate(ts) {
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function flattenUnread(articles, feedNameById) {
  const items = [];
  for (const feedId of Object.keys(articles || {})) {
    for (const a of articles[feedId] || []) {
      if (!a.read) {
        items.push(Object.assign({ feedId, feedName: feedNameById[feedId] || '' }, a));
      }
    }
  }
  items.sort((a, b) => (b.pubDate || 0) - (a.pubDate || 0));
  return items;
}

async function markRead(feedId, articleId) {
  const articles = await RSSLib.loadArticles();
  const list = articles[feedId] || [];
  const target = list.find(x => x.id === articleId);
  if (target) {
    target.read = true;
    await RSSLib.saveArticles({ [feedId]: list });
  }
}

async function toggleStar(feedId, articleId) {
  const articles = await RSSLib.loadArticles();
  const list = articles[feedId] || [];
  const target = list.find(x => x.id === articleId);
  if (!target) return;
  target.starred = !target.starred;
  await RSSLib.saveArticles({ [feedId]: list });
}

async function deleteArticle(feedId, articleId) {
  const articles = await RSSLib.loadArticles();
  const list = articles[feedId] || [];
  const idx = list.findIndex(x => x.id === articleId);
  if (idx === -1) return;
  list.splice(idx, 1);

  const data = await getStorage(['deleted']);
  const deleted = data.deleted || {};
  const delList = deleted[feedId] || [];
  if (!delList.includes(articleId)) delList.push(articleId);
  deleted[feedId] = delList.slice(-2000);

  await RSSLib.saveArticles({ [feedId]: list });
  await setStorage({ deleted });
}

function render(items) {
  const list = document.getElementById('list');
  list.textContent = '';
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = '暂无未读文章';
    list.appendChild(empty);
    return;
  }
  for (const item of items) {
    const el = document.createElement('div');
    el.className = 'item';

    const title = document.createElement('div');
    title.className = 'item-title';
    title.textContent = item.title || '(无标题)';

    el.appendChild(title);

    const meta = document.createElement('div');
    meta.className = 'item-meta';

    const feed = document.createElement('span');
    feed.className = 'item-feed';
    const dateStr = item.pubDate ? formatDate(item.pubDate) : '';
    feed.textContent = dateStr ? `${item.feedName} | ${dateStr}` : item.feedName;

    const readBtn = document.createElement('button');
    readBtn.className = 'mark-read';
    readBtn.textContent = '已读';
    readBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await markRead(item.feedId, item.id);
      main();
    });

    const starBtn = document.createElement('button');
    starBtn.className = 'mark-star' + (item.starred ? ' starred' : '');
    starBtn.textContent = item.starred ? '★' : '☆';
    starBtn.title = item.starred ? '取消收藏' : '收藏';
    starBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await toggleStar(item.feedId, item.id);
      main();
    });

    const delBtn = document.createElement('button');
    delBtn.className = 'mark-delete';
    delBtn.textContent = '删除';
    delBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await deleteArticle(item.feedId, item.id);
      main();
    });

    const actions = document.createElement('span');
    actions.className = 'item-actions';
    actions.appendChild(readBtn);
    actions.appendChild(starBtn);
    actions.appendChild(delBtn);

    meta.appendChild(feed);
    meta.appendChild(actions);
    el.appendChild(meta);

    el.addEventListener('click', async () => {
      await markRead(item.feedId, item.id);
      if (item.link) chrome.tabs.create({ url: item.link });
      window.close();
    });

    list.appendChild(el);
  }
}

async function main() {
  const data = await getStorage(['feeds']);
  const feedNameById = {};
  for (const f of data.feeds || []) feedNameById[f.id] = f.name;
  const articles = await RSSLib.loadArticles();
  const items = flattenUnread(articles, feedNameById).slice(0, 15);
  render(items);
}

main();
