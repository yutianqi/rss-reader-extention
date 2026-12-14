const test = require('node:test');
const assert = require('node:assert');
const { RSSLib } = require('../lib/article.js');

test('patchArticle updates matching article read flag', () => {
  const list = [{ id: 'a', read: false }, { id: 'b', read: false }];
  const out = RSSLib.patchArticle(list, 'a', { read: true });
  assert.strictEqual(out.find(x => x.id === 'a').read, true);
  assert.strictEqual(out.find(x => x.id === 'b').read, false);
});

test('patchArticle leaves list unchanged when id missing', () => {
  const list = [{ id: 'a', read: false }];
  const out = RSSLib.patchArticle(list, 'zzz', { read: true });
  assert.deepStrictEqual(out, [{ id: 'a', read: false }]);
});

test('patchArticle does not mutate the input list', () => {
  const list = [{ id: 'a', read: false }];
  RSSLib.patchArticle(list, 'a', { read: true });
  assert.strictEqual(list[0].read, false);
});

test('removeArticle drops the matching id', () => {
  const list = [{ id: 'a' }, { id: 'b' }];
  const out = RSSLib.removeArticle(list, 'a');
  assert.deepStrictEqual(out, [{ id: 'b' }]);
});

test('removeArticle returns same content when id missing', () => {
  const list = [{ id: 'a' }];
  const out = RSSLib.removeArticle(list, 'zzz');
  assert.deepStrictEqual(out, [{ id: 'a' }]);
});

test('summarizeUnread counts unread per feed', () => {
  const map = {
    f1: [{ read: false }, { read: true }, { read: false }],
    f2: [{ read: true }]
  };
  const summary = RSSLib.summarizeUnread(map);
  assert.strictEqual(summary.f1, 2);
  assert.strictEqual(summary.f2, 0);
});

test('summarizeUnread handles empty and missing lists', () => {
  assert.deepStrictEqual(RSSLib.summarizeUnread({}), {});
  assert.strictEqual(RSSLib.summarizeUnread({ f1: [] }).f1, 0);
  assert.strictEqual(RSSLib.summarizeUnread({ f1: null }).f1, 0);
});

test('totalUnread sums all feed counts', () => {
  assert.strictEqual(RSSLib.totalUnread({ f1: 2, f2: 0, f3: 5 }), 7);
  assert.strictEqual(RSSLib.totalUnread({}), 0);
});

test('summaryFromChanges updates counts for provided feed lists', () => {
  const prev = { f1: 3, f2: 1 };
  const changes = {
    'articles:f1': { oldValue: [{ read: false }], newValue: [{ read: true }, { read: false }] }
  };
  const next = RSSLib.summaryFromChanges(prev, changes);
  assert.strictEqual(next.f1, 1);
  assert.strictEqual(next.f2, 1);
});

test('summaryFromChanges drops feed when its list is removed', () => {
  const prev = { f1: 3, f2: 1 };
  const changes = { 'articles:f2': { oldValue: [{ read: false }], newValue: undefined } };
  const next = RSSLib.summaryFromChanges(prev, changes);
  assert.strictEqual(next.f1, 3);
  assert.strictEqual(next.f2, undefined);
});

test('countUnread counts only unread in a list', () => {
  assert.strictEqual(RSSLib.countUnread([{ read: false }, { read: true }, {}]), 2);
  assert.strictEqual(RSSLib.countUnread([]), 0);
  assert.strictEqual(RSSLib.countUnread(null), 0);
});

test('collectStarredFromMap flattens starred articles sorted by pubDate desc', () => {
  const map = {
    f1: [{ id: 'a', starred: true, pubDate: 1 }, { id: 'b', starred: false, pubDate: 9 }],
    f2: [{ id: 'c', starred: true, pubDate: 5 }]
  };
  const names = { f1: 'One', f2: 'Two' };
  const out = RSSLib.collectStarredFromMap(map, names);
  assert.deepStrictEqual(out.map(x => x.id), ['c', 'a']);
  assert.strictEqual(out[0].feedId, 'f2');
  assert.strictEqual(out[0].feedName, 'Two');
});
