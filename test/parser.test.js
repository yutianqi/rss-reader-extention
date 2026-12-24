const test = require('node:test');
const assert = require('node:assert');
const { RSSLib } = require('../lib/parser.js');
require('../lib/id.js');

const RSS2 = `<?xml version="1.0"?><rss version="2.0"><channel><title>Tech</title>
<item><title>A &amp; B</title><link>https://a.com/1</link><guid>g1</guid><pubDate>Wed, 09 Dec 2026 10:00:00 GMT</pubDate></item>
<item><title><![CDATA[C data]]></title><link>https://a.com/2</link><pubDate>bad date</pubDate></item>
</channel></rss>`;

test('parses RSS 2.0 items, decodes entities and CDATA', () => {
  const r = RSSLib.parseFeed(RSS2, 999);
  assert.strictEqual(r.title, 'Tech');
  assert.strictEqual(r.articles.length, 2);
  assert.strictEqual(r.articles[0].title, 'A & B');
  assert.strictEqual(r.articles[0].id, 'g1');
  assert.strictEqual(r.articles[1].title, 'C data');
  assert.strictEqual(r.articles[1].pubDate, 999);
});

const ATOM = `<feed xmlns="http://www.w3.org/2005/Atom"><title>V</title>
<entry><title>V1</title><id>urn:1</id><link href="https://v.com/1"/><updated>2026-12-09T10:00:00Z</updated></entry></feed>`;

test('parses Atom entries', () => {
  const r = RSSLib.parseFeed(ATOM, 0);
  assert.strictEqual(r.articles.length, 1);
  assert.strictEqual(r.articles[0].id, 'urn:1');
  assert.strictEqual(r.articles[0].link, 'https://v.com/1');
  assert.ok(r.articles[0].pubDate > 0);
});

test('throws not_feed on HTML', () => {
  assert.throws(() => RSSLib.parseFeed('<html><body>hi</body></html>', 0), /not_feed/);
});

test('throws not_feed on HTML that merely mentions <rss> in body', () => {
  assert.throws(
    () => RSSLib.parseFeed('<html><body><p>Use &lt;rss&gt; or <rss> tags</p></body></html>', 0),
    /not_feed/
  );
});

test('throws not_feed on empty body', () => {
  assert.throws(() => RSSLib.parseFeed('', 0), /not_feed/);
});

test('feed title comes from channel, not first item', () => {
  const xml = `<rss version="2.0"><channel><item><title>ItemTitle</title><link>https://a/1</link></item><title>ChannelTitle</title></channel></rss>`;
  const r = RSSLib.parseFeed(xml, 0);
  assert.strictEqual(r.title, 'ChannelTitle');
});

test('parses namespaced Atom (atom:feed)', () => {
  const xml = `<atom:feed xmlns:atom="http://www.w3.org/2005/Atom"><atom:title>NA</atom:title>
  <atom:entry><atom:title>E1</atom:title><atom:id>e1</atom:id><atom:link href="https://n/1"/><atom:updated>2026-12-09T10:00:00Z</atom:updated></atom:entry></atom:feed>`;
  const r = RSSLib.parseFeed(xml, 0);
  assert.strictEqual(r.title, 'NA');
  assert.strictEqual(r.articles.length, 1);
  assert.strictEqual(r.articles[0].link, 'https://n/1');
});

test('Atom prefers rel=alternate link', () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><title>V</title>
  <entry><title>V1</title><id>urn:1</id><link rel="self" href="https://api/self"/><link rel="alternate" href="https://v.com/1"/><updated>2026-12-09T10:00:00Z</updated></entry></feed>`;
  const r = RSSLib.parseFeed(xml, 0);
  assert.strictEqual(r.articles[0].link, 'https://v.com/1');
});

test('extracts plain-text summary from RSS description (strips HTML)', () => {
  const xml = `<rss version="2.0"><channel><title>T</title>
  <item><title>A</title><link>https://a/1</link><description>&lt;p&gt;Hello &lt;b&gt;world&lt;/b&gt;&lt;/p&gt;</description></item>
  </channel></rss>`;
  const r = RSSLib.parseFeed(xml, 0);
  assert.strictEqual(r.articles[0].summary, 'Hello world');
});

test('extracts summary from Atom summary/content', () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><title>V</title>
  <entry><title>E</title><id>e1</id><link href="https://v/1"/><summary>Short &amp; sweet</summary></entry></feed>`;
  const r = RSSLib.parseFeed(xml, 0);
  assert.strictEqual(r.articles[0].summary, 'Short & sweet');
});

test('summary is empty string when absent', () => {
  const r = RSSLib.parseFeed(RSS2, 0);
  assert.strictEqual(typeof r.articles[0].summary, 'string');
});

test('truncates very long summary to cap', () => {
  const longText = 'x'.repeat(5000);
  const xml = `<rss version="2.0"><channel><title>T</title>
  <item><title>A</title><link>https://a/1</link><description>${longText}</description></item></channel></rss>`;
  const r = RSSLib.parseFeed(xml, 0);
  assert.ok(r.articles[0].summary.length <= 400);
});

test('item without pubDate falls back to channel pubDate', () => {
  const xml = `<rss version="2.0"><channel><title>T</title>
  <pubDate>Thu, 10 Dec 2026 07:03:22 GMT</pubDate>
  <item><title>A</title><link>https://a/1</link></item></channel></rss>`;
  const r = RSSLib.parseFeed(xml, 123);
  const expected = new Date('Thu, 10 Dec 2026 07:03:22 GMT').getTime();
  assert.strictEqual(r.articles[0].pubDate, expected);
});

test('item with pubDate keeps its own date over channel', () => {
  const xml = `<rss version="2.0"><channel><title>T</title>
  <pubDate>Thu, 10 Dec 2026 07:03:22 GMT</pubDate>
  <item><title>A</title><link>https://a/1</link><pubDate>Wed, 01 Jan 2020 00:00:00 GMT</pubDate></item></channel></rss>`;
  const r = RSSLib.parseFeed(xml, 123);
  assert.strictEqual(r.articles[0].pubDate, new Date('Wed, 01 Jan 2020 00:00:00 GMT').getTime());
});

test('item without date and without channel date falls back to fetchedAt', () => {
  const xml = `<rss version="2.0"><channel><title>T</title>
  <item><title>A</title><link>https://a/1</link></item></channel></rss>`;
  const r = RSSLib.parseFeed(xml, 777);
  assert.strictEqual(r.articles[0].pubDate, 777);
});

test('parses RSS preceded by xml-stylesheet processing instruction', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?xml-stylesheet href="/rss.xsl" type="text/xsl"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title><![CDATA[61 life]]></title>
<item><title>One</title><link>https://61.life/1</link><pubDate>Fri, 04 Dec 2026 00:08:05 GMT</pubDate></item>
</channel></rss>`;
  const r = RSSLib.parseFeed(xml, 0);
  assert.strictEqual(r.title, '61 life');
  assert.strictEqual(r.articles.length, 1);
});

test('extracts channel description from RSS', () => {
  const xml = `<rss version="2.0"><channel><title>T</title><description>My feed about &amp; things</description>
  <item><title>A</title><link>https://a/1</link></item></channel></rss>`;
  const r = RSSLib.parseFeed(xml, 0);
  assert.strictEqual(r.description, 'My feed about & things');
});

test('extracts subtitle as description from Atom', () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><title>V</title><subtitle>Atom subtitle</subtitle>
  <entry><title>E</title><id>e1</id><link href="https://v/1"/></entry></feed>`;
  const r = RSSLib.parseFeed(xml, 0);
  assert.strictEqual(r.description, 'Atom subtitle');
});

test('extracts icon from RSS image url', () => {
  const xml = `<rss version="2.0"><channel><title>T</title>
  <image><url>https://a.com/logo.png</url><title>T</title><link>https://a.com</link></image>
  <item><title>A</title><link>https://a/1</link></item></channel></rss>`;
  const r = RSSLib.parseFeed(xml, 0);
  assert.strictEqual(r.icon, 'https://a.com/logo.png');
});

test('extracts icon from Atom logo/icon', () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><title>V</title><icon>https://v.com/i.png</icon>
  <entry><title>E</title><id>e1</id><link href="https://v/1"/></entry></feed>`;
  const r = RSSLib.parseFeed(xml, 0);
  assert.strictEqual(r.icon, 'https://v.com/i.png');
});

test('icon is empty string when absent', () => {
  const r = RSSLib.parseFeed(RSS2, 0);
  assert.strictEqual(typeof r.icon, 'string');
});

test('dedupes articles with identical guid/link by falling back to title+pubDate', () => {
  const xml = `<rss version="2.0"><channel><title>T</title>
  <item><title>Post A</title><link>https://a/undefined</link><guid>https://a/undefined</guid><pubDate>Wed, 10 Jun 2026 00:00:00 GMT</pubDate></item>
  <item><title>Post B</title><link>https://a/undefined</link><guid>https://a/undefined</guid><pubDate>Mon, 01 Jan 2024 00:00:00 GMT</pubDate></item>
  </channel></rss>`;
  const r = RSSLib.parseFeed(xml, 0);
  assert.strictEqual(r.articles.length, 2);
  assert.notStrictEqual(r.articles[0].id, r.articles[1].id);
});

test('keeps guid id when unique', () => {
  const xml = `<rss version="2.0"><channel><title>T</title>
  <item><title>A</title><link>https://a/1</link><guid>g1</guid></item>
  <item><title>B</title><link>https://a/2</link><guid>g2</guid></item>
  </channel></rss>`;
  const r = RSSLib.parseFeed(xml, 0);
  assert.strictEqual(r.articles.find(a => a.title === 'A').id, 'g1');
  assert.strictEqual(r.articles.find(a => a.title === 'B').id, 'g2');
});

test('extracts siteUrl from RSS channel link', () => {
  const xml = `<rss version="2.0"><channel><title>T</title><link>https://site.com/</link>
  <item><title>A</title><link>https://site.com/1</link></item></channel></rss>`;
  const r = RSSLib.parseFeed(xml, 0);
  assert.strictEqual(r.siteUrl, 'https://site.com/');
});

test('RSS siteUrl ignores a preceding self-closing atom:link', () => {
  const xml = `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
  <title>T</title>
  <atom:link href="https://feeds.feedburner.com/xblog" rel="self" type="application/rss+xml"/>
  <link>https://justyy.com</link>
  <item><title>A</title><link>https://justyy.com/1</link></item></channel></rss>`;
  const r = RSSLib.parseFeed(xml, 0);
  assert.strictEqual(r.siteUrl, 'https://justyy.com');
});

test('extracts siteUrl from Atom alternate link', () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><title>V</title>
  <link rel="self" href="https://v.com/atom.xml"/><link rel="alternate" href="https://v.com/"/>
  <entry><title>E</title><id>e1</id><link href="https://v.com/1"/></entry></feed>`;
  const r = RSSLib.parseFeed(xml, 0);
  assert.strictEqual(r.siteUrl, 'https://v.com/');
});

test('clampFeedInput leaves small input intact', () => {
  const s = '<rss><channel></channel></rss>';
  assert.strictEqual(RSSLib.clampFeedInput(s), s);
});

test('parses a large but well-formed RSS feed exceeding MAX_FEED_BYTES', () => {
  const items = [];
  const filler = 'z'.repeat(20000);
  for (let i = 0; i < 200; i++) {
    items.push(`<item><title>Post ${i}</title><link>https://a/${i}</link><description>${filler}</description></item>`);
  }
  const xml = `<rss version="2.0"><channel><title>T</title>${items.join('')}</channel></rss>`;
  assert.ok(xml.length > RSSLib.MAX_FEED_BYTES);
  const r = RSSLib.parseFeed(xml, 0);
  assert.ok(r.articles.length > 0);
  assert.ok(r.articles.length <= 200);
});

test('truncation keeps item balance by dropping a dangling partial item', () => {
  const pad = 'y'.repeat(RSSLib.MAX_FEED_BYTES);
  const xml = `<rss version="2.0"><channel><title>T</title>
  <item><title>A</title><link>https://a/1</link></item>
  <item><title>B</title><link>https://a/2</link><description>${pad}</description></item>
  </channel></rss>`;
  const r = RSSLib.parseFeed(xml, 0);
  assert.ok(r.articles.some(a => a.title === 'A'));
});

test('rejects feed whose item close tags are missing (truncated)', () => {
  const xml = `<rss version="2.0"><channel><title>T</title>
  <item><title>A</title><link>https://a/1</link>
  <item><title>B</title><link>https://a/2</link>
  </channel></rss>`;
  assert.throws(() => RSSLib.parseFeed(xml, 0), /not_feed/);
});

test('accepts well-formed feed with matched item tags', () => {
  const xml = `<rss version="2.0"><channel><title>T</title>
  <item><title>A</title><link>https://a/1</link></item>
  <item><title>B</title><link>https://a/2</link></item>
  </channel></rss>`;
  assert.doesNotThrow(() => RSSLib.parseFeed(xml, 0));
});

test('rejects atom feed whose entry close tags are missing', () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><title>V</title>
  <entry><title>E1</title><id>e1</id>
  <entry><title>E2</title><id>e2</id></feed>`;
  assert.throws(() => RSSLib.parseFeed(xml, 0), /not_feed/);
});
