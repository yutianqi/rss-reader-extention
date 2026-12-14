const test = require('node:test');
const assert = require('node:assert');
const { RSSLib } = require('../lib/merge.js');

test('keeps read state and adds new as unread', () => {
  const existing = [{ id: 'a', title: 'A', link: 'l', pubDate: 2, read: true }];
  const incoming = [
    { id: 'a', title: 'A2', link: 'l', pubDate: 2 },
    { id: 'b', title: 'B', link: 'l2', pubDate: 1 }
  ];
  const out = RSSLib.mergeArticles(existing, incoming, 200);
  const a = out.find(x => x.id === 'a');
  assert.strictEqual(a.read, true);
  assert.strictEqual(a.title, 'A2');
  assert.strictEqual(out.find(x => x.id === 'b').read, false);
});

test('sorts desc and trims to limit', () => {
  const incoming = Array.from({ length: 5 }, (_, i) => ({ id: 'i' + i, title: 't', link: 'l', pubDate: i }));
  const out = RSSLib.mergeArticles([], incoming, 3);
  assert.strictEqual(out.length, 3);
  assert.deepStrictEqual(out.map(x => x.pubDate), [4, 3, 2]);
});

test('does not resurrect read=false for read article', () => {
  const existing = [{ id: 'a', title: 'A', link: 'l', pubDate: 1, read: true }];
  const incoming = [{ id: 'a', title: 'A', link: 'l', pubDate: 1 }];
  assert.strictEqual(RSSLib.mergeArticles(existing, incoming)[0].read, true);
});

test('keeps existing pubDate when re-fetched article has a different date', () => {
  const existing = [{ id: 'a', title: 'A', link: 'l', pubDate: 100, read: false }];
  const incoming = [{ id: 'a', title: 'A2', link: 'l', pubDate: 999 }];
  const out = RSSLib.mergeArticles(existing, incoming);
  const a = out.find(x => x.id === 'a');
  assert.strictEqual(a.pubDate, 100);
  assert.strictEqual(a.title, 'A2');
});

test('new articles are not starred by default', () => {
  const out = RSSLib.mergeArticles([], [{ id: 'a', title: 'A', link: 'l', pubDate: 1 }]);
  assert.strictEqual(out[0].starred, false);
});

test('preserves starred flag on existing articles', () => {
  const existing = [{ id: 'a', title: 'A', link: 'l', pubDate: 1, starred: true }];
  const out = RSSLib.mergeArticles(existing, [{ id: 'a', title: 'A', link: 'l', pubDate: 1 }]);
  assert.strictEqual(out.find(x => x.id === 'a').starred, true);
});

test('trim keeps starred articles beyond limit and fills with newest unstarred', () => {
  const existing = [];
  const incoming = [];
  for (let i = 0; i < 5; i++) {
    incoming.push({ id: 'id' + i, title: 'T' + i, link: 'l', pubDate: i });
  }
  existing.push({ id: 'old-star', title: 'S', link: 'l', pubDate: -100, starred: true });
  const out = RSSLib.mergeArticles(existing, incoming, 3);
  assert.ok(out.find(x => x.id === 'old-star'), 'starred kept even though oldest');
  const unstarred = out.filter(x => !x.starred);
  assert.strictEqual(unstarred.length, 2);
  assert.deepStrictEqual(unstarred.map(x => x.pubDate), [4, 3]);
});

test('carries summary on new and updated articles', () => {
  const existing = [{ id: 'a', title: 'A', link: 'l', pubDate: 1, read: false, summary: 'old' }];
  const incoming = [
    { id: 'a', title: 'A', link: 'l', pubDate: 1, summary: 'new' },
    { id: 'b', title: 'B', link: 'l2', pubDate: 2, summary: 'bee' }
  ];
  const out = RSSLib.mergeArticles(existing, incoming);
  assert.strictEqual(out.find(x => x.id === 'a').summary, 'new');
  assert.strictEqual(out.find(x => x.id === 'b').summary, 'bee');
});

test('excludes deleted ids from merge', () => {
  const existing = [];
  const incoming = [
    { id: 'a', title: 'A', link: 'l', pubDate: 1 },
    { id: 'b', title: 'B', link: 'l2', pubDate: 2 }
  ];
  const out = RSSLib.mergeArticles(existing, incoming, 200, new Set(['a']));
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].id, 'b');
});

test('deleted ids also pruned from existing', () => {
  const existing = [{ id: 'a', title: 'A', link: 'l', pubDate: 1, read: true }];
  const out = RSSLib.mergeArticles(existing, [], 200, new Set(['a']));
  assert.strictEqual(out.length, 0);
});

test('starred articles capped at starred limit, oldest evicted', () => {
  const existing = [];
  for (let i = 0; i < 10; i++) {
    existing.push({ id: 's' + i, title: 'S' + i, link: 'l', pubDate: i, starred: true });
  }
  const out = RSSLib.mergeArticles(existing, [], 200, undefined, 5);
  const starred = out.filter(x => x.starred);
  assert.strictEqual(starred.length, 5);
  assert.deepStrictEqual(starred.map(x => x.pubDate).sort((a, b) => a - b), [5, 6, 7, 8, 9]);
});

test('starred cap does not affect non-starred room beyond max', () => {
  const existing = [
    { id: 's0', title: 'S', link: 'l', pubDate: 100, starred: true },
    { id: 's1', title: 'S', link: 'l', pubDate: 101, starred: true }
  ];
  const incoming = Array.from({ length: 5 }, (_, i) => ({ id: 'i' + i, title: 'T', link: 'l', pubDate: i }));
  const out = RSSLib.mergeArticles(existing, incoming, 3, undefined, 500);
  assert.strictEqual(out.filter(x => x.starred).length, 2);
  assert.strictEqual(out.filter(x => !x.starred).length, 1);
});

test('default starred limit keeps prior behavior for few starred', () => {
  const existing = [{ id: 'a', title: 'A', link: 'l', pubDate: 1, starred: true }];
  const out = RSSLib.mergeArticles(existing, [], 200);
  assert.strictEqual(out.filter(x => x.starred).length, 1);
});
