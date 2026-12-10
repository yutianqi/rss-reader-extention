const test = require('node:test');
const assert = require('node:assert');
const { RSSLib } = require('../lib/id.js');

test('makeArticleId prefers guid', () => {
  assert.strictEqual(
    RSSLib.makeArticleId({ guid: 'g1', link: 'http://a/1', title: 't', pubDate: 1 }),
    'g1'
  );
});

test('makeArticleId falls back to link', () => {
  assert.strictEqual(
    RSSLib.makeArticleId({ guid: '', link: 'http://a/1', title: 't', pubDate: 1 }),
    'http://a/1'
  );
});

test('makeArticleId falls back to title+pubDate hash, stable', () => {
  const a = RSSLib.makeArticleId({ guid: '', link: '', title: 'Hello', pubDate: 123 });
  const b = RSSLib.makeArticleId({ guid: '', link: '', title: 'Hello', pubDate: 123 });
  assert.strictEqual(a, b);
  assert.ok(a.length > 0);
});

test('makeFeedHash is stable for same url', () => {
  assert.strictEqual(RSSLib.makeFeedHash('http://x/feed'), RSSLib.makeFeedHash('http://x/feed'));
});
