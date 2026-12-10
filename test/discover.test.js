const test = require('node:test');
const assert = require('node:assert');
const { RSSLib } = require('../lib/discover.js');

test('extracts rss/atom links from head', () => {
  const html = `<html><head>
  <link rel="alternate" type="application/rss+xml" title="RSS" href="/feed.xml">
  <link rel="alternate" type="application/atom+xml" href="https://x.com/atom.xml">
  <link rel="stylesheet" href="/style.css">
  </head><body></body></html>`;
  const urls = RSSLib.parseFeedLinks(html, 'https://site.com/page');
  assert.deepStrictEqual(urls, ['https://site.com/feed.xml', 'https://x.com/atom.xml']);
});

test('handles json feed type', () => {
  const html = `<link rel="alternate" type="application/feed+json" href="feed.json">`;
  const urls = RSSLib.parseFeedLinks(html, 'https://site.com/dir/page');
  assert.deepStrictEqual(urls, ['https://site.com/dir/feed.json']);
});

test('ignores links without alternate or feed type', () => {
  const html = `<link rel="alternate" type="text/html" href="/x">
  <link rel="icon" href="/favicon.ico">`;
  const urls = RSSLib.parseFeedLinks(html, 'https://site.com/');
  assert.deepStrictEqual(urls, []);
});

test('dedupes identical urls', () => {
  const html = `<link rel="alternate" type="application/rss+xml" href="/feed">
  <link rel="alternate" type="application/rss+xml" href="/feed">`;
  const urls = RSSLib.parseFeedLinks(html, 'https://site.com/');
  assert.deepStrictEqual(urls, ['https://site.com/feed']);
});

test('returns empty on empty input', () => {
  assert.deepStrictEqual(RSSLib.parseFeedLinks('', 'https://s.com'), []);
  assert.deepStrictEqual(RSSLib.parseFeedLinks(null, 'https://s.com'), []);
});
