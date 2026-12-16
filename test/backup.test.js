const test = require('node:test');
const assert = require('node:assert');
const { RSSLib } = require('../lib/backup.js');
require('../lib/id.js');

test('buildBackup includes feeds and articles', () => {
  const feeds = [{ id: 'f1', name: 'A', url: 'https://a/feed' }];
  const articles = { f1: [{ id: 'a1', title: 'T', link: 'l', pubDate: 1, read: true }] };
  const b = RSSLib.buildBackup(feeds, articles, 123);
  assert.strictEqual(b.version, 1);
  assert.strictEqual(b.exportedAt, 123);
  assert.deepStrictEqual(b.feeds, feeds);
  assert.deepStrictEqual(b.articles, articles);
});

test('mergeBackup adds new feeds by url and keeps existing', () => {
  const current = [{ id: 'f1', name: 'A', url: 'https://a/feed' }];
  const backup = { feeds: [{ id: 'bx', name: 'A2', url: 'https://a/feed' }, { id: 'by', name: 'B', url: 'https://b/feed' }], articles: {} };
  const out = RSSLib.mergeBackup(current, {}, backup);
  assert.strictEqual(out.feeds.length, 2);
  assert.ok(out.feeds.find(f => f.url === 'https://a/feed'));
  assert.ok(out.feeds.find(f => f.url === 'https://b/feed'));
  assert.strictEqual(out.addedFeeds, 1);
});

test('mergeBackup applies read state by article id to current articles', () => {
  const currentFeeds = [{ id: 'f1', name: 'A', url: 'https://a/feed' }];
  const currentArticles = { f1: [
    { id: 'a1', title: 'T1', link: 'l1', pubDate: 2, read: false },
    { id: 'a2', title: 'T2', link: 'l2', pubDate: 1, read: false }
  ] };
  const backup = {
    feeds: [{ id: 'old', name: 'A', url: 'https://a/feed' }],
    articles: { old: [
      { id: 'a1', title: 'T1', link: 'l1', pubDate: 2, read: true },
      { id: 'a2', title: 'T2', link: 'l2', pubDate: 1, read: false }
    ] }
  };
  const out = RSSLib.mergeBackup(currentFeeds, currentArticles, backup);
  assert.strictEqual(out.articles.f1.find(a => a.id === 'a1').read, true);
  assert.strictEqual(out.articles.f1.find(a => a.id === 'a2').read, false);
});

test('mergeBackup restores backup articles for feeds present in backup but not current', () => {
  const currentFeeds = [];
  const currentArticles = {};
  const backup = {
    feeds: [{ id: 'old', name: 'B', url: 'https://b/feed' }],
    articles: { old: [{ id: 'b1', title: 'T', link: 'l', pubDate: 5, read: true }] }
  };
  const out = RSSLib.mergeBackup(currentFeeds, currentArticles, backup);
  const restoredFeed = out.feeds.find(f => f.url === 'https://b/feed');
  assert.ok(restoredFeed);
  assert.strictEqual(out.articles[restoredFeed.id][0].read, true);
});

test('mergeBackup tolerates malformed backup', () => {
  const out = RSSLib.mergeBackup([{ id: 'f1', name: 'A', url: 'https://a/feed' }], {}, {});
  assert.strictEqual(out.feeds.length, 1);
  assert.ok(out.articles);
});

test('buildBackup includes deleted records when provided', () => {
  const b = RSSLib.buildBackup([], {}, 1, { f1: ['x', 'y'] });
  assert.deepStrictEqual(b.deleted, { f1: ['x', 'y'] });
});

test('mergeBackup restores deleted ids and strips deleted articles', () => {
  const currentFeeds = [{ id: 'f1', name: 'A', url: 'https://a/feed' }];
  const currentArticles = { f1: [{ id: 'a1', title: 'T', link: 'l', pubDate: 1, read: false }] };
  const backup = {
    feeds: [{ id: 'old', name: 'A', url: 'https://a/feed' }],
    articles: { old: [{ id: 'a1', title: 'T', link: 'l', pubDate: 1, read: false }, { id: 'a2', title: 'X', link: 'l2', pubDate: 2, read: false }] },
    deleted: { old: ['a2'] }
  };
  const out = RSSLib.mergeBackup(currentFeeds, currentArticles, backup, { f1: ['keep'] });
  assert.deepStrictEqual(out.deleted.f1.includes('a2'), true);
  assert.deepStrictEqual(out.deleted.f1.includes('keep'), true);
  assert.strictEqual(out.articles.f1.find(a => a.id === 'a2'), undefined);
});

test('mergeBackup merges existing deleted records with backup', () => {
  const current = [{ id: 'f1', name: 'A', url: 'https://a/feed' }];
  const out = RSSLib.mergeBackup(current, {}, { feeds: [], articles: {}, deleted: {} }, { f1: ['z'] });
  assert.deepStrictEqual(out.deleted.f1, ['z']);
});

test('mergeBackup restores starred state on existing articles', () => {
  const currentFeeds = [{ id: 'f1', name: 'A', url: 'https://a/feed' }];
  const currentArticles = { f1: [
    { id: 'a1', title: 'T1', link: 'l1', pubDate: 2, read: true, starred: false },
    { id: 'a2', title: 'T2', link: 'l2', pubDate: 1, read: false, starred: false }
  ] };
  const backup = {
    feeds: [{ id: 'old', name: 'A', url: 'https://a/feed' }],
    articles: { old: [
      { id: 'a1', title: 'T1', link: 'l1', pubDate: 2, read: true, starred: true },
      { id: 'a2', title: 'T2', link: 'l2', pubDate: 1, read: false, starred: false }
    ] }
  };
  const out = RSSLib.mergeBackup(currentFeeds, currentArticles, backup);
  assert.strictEqual(out.articles.f1.find(a => a.id === 'a1').starred, true);
  assert.strictEqual(out.articles.f1.find(a => a.id === 'a2').starred, false);
});

test('mergeBackup restores starred state on newly added articles', () => {
  const backup = {
    feeds: [{ id: 'old', name: 'B', url: 'https://b/feed' }],
    articles: { old: [{ id: 'b1', title: 'T', link: 'l', pubDate: 5, read: false, starred: true }] }
  };
  const out = RSSLib.mergeBackup([], {}, backup);
  const restoredFeed = out.feeds.find(f => f.url === 'https://b/feed');
  assert.strictEqual(out.articles[restoredFeed.id][0].starred, true);
});
