const test = require('node:test');
const assert = require('node:assert');
const { RSSLib } = require('../lib/icon.js');

test('uses feed-provided icon resolved against feed url', () => {
  const out = RSSLib.resolveFeedIcon('https://cdn.example.com/i.png', 'https://feed.example.com/rss', 'https://example.com');
  assert.strictEqual(out, 'https://cdn.example.com/i.png');
});

test('resolves relative feed icon against feed url', () => {
  const out = RSSLib.resolveFeedIcon('/logo.png', 'https://feed.example.com/rss', 'https://example.com');
  assert.strictEqual(out, 'https://feed.example.com/logo.png');
});

test('falls back to favicon on siteUrl host when no feed icon', () => {
  const out = RSSLib.resolveFeedIcon('', 'https://feeds.feedburner.com/zhihua-xblog', 'https://justyy.com');
  assert.strictEqual(out, 'https://justyy.com/favicon.ico');
});

test('falls back to favicon on feed url host when no siteUrl', () => {
  const out = RSSLib.resolveFeedIcon('', 'https://feeds.feedburner.com/zhihua-xblog', '');
  assert.strictEqual(out, 'https://feeds.feedburner.com/favicon.ico');
});

test('ignores invalid siteUrl and uses feed url host', () => {
  const out = RSSLib.resolveFeedIcon('', 'https://feed.example.com/rss', 'not a url');
  assert.strictEqual(out, 'https://feed.example.com/favicon.ico');
});

test('returns empty string when both urls invalid', () => {
  assert.strictEqual(RSSLib.resolveFeedIcon('', 'not a url', ''), '');
});
