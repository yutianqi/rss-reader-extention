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

    meta.appendChild(feed);
    meta.appendChild(readBtn);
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
