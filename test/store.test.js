const test = require('node:test');
const assert = require('node:assert');
const { RSSLib } = require('../lib/store.js');

test('feedKey prefixes feed id', () => {
  assert.strictEqual(RSSLib.feedKey('abc'), 'articles:abc');
});

test('parseArticleMap gathers per-feed keys', () => {
  const obj = { 'articles:f1': [{ id: 'a' }], 'articles:f2': [{ id: 'b' }], feeds: [] };
  const map = RSSLib.parseArticleMap(obj);
  assert.deepStrictEqual(map, { f1: [{ id: 'a' }], f2: [{ id: 'b' }] });
});

test('parseArticleMap includes legacy articles map', () => {
  const obj = { articles: { f1: [{ id: 'a' }] }, 'articles:f2': [{ id: 'b' }] };
  const map = RSSLib.parseArticleMap(obj);
  assert.deepStrictEqual(map, { f1: [{ id: 'a' }], f2: [{ id: 'b' }] });
});

test('feedFromStorage reads per-feed key', () => {
  const obj = { 'articles:f1': [{ id: 'a' }] };
  assert.deepStrictEqual(RSSLib.feedFromStorage(obj, 'f1'), [{ id: 'a' }]);
});

test('feedFromStorage falls back to legacy articles map', () => {
  const obj = { articles: { f1: [{ id: 'legacy' }] } };
  assert.deepStrictEqual(RSSLib.feedFromStorage(obj, 'f1'), [{ id: 'legacy' }]);
});

test('feedFromStorage returns empty array for missing feed', () => {
  assert.deepStrictEqual(RSSLib.feedFromStorage({}, 'nope'), []);
});
