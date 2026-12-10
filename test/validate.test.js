const test = require('node:test');
const assert = require('node:assert');
const { RSSLib } = require('../lib/validate.js');
require('../lib/id.js');

test('parses name###url lines', () => {
  const r = RSSLib.parseSubscriptionLines('科技###https://a.com/feed\n\n坏行\n视频###https://b.com/rss');
  assert.strictEqual(r.ok.length, 2);
  assert.deepStrictEqual(r.ok[0], { name: '科技', url: 'https://a.com/feed' });
  assert.strictEqual(r.invalid.length, 1);
  assert.strictEqual(r.invalid[0].raw, '坏行');
});

test('rejects non-http url', () => {
  const r = RSSLib.parseSubscriptionLines('x###ftp://a');
  assert.strictEqual(r.ok.length, 0);
  assert.strictEqual(r.invalid[0].reason, '地址无效');
});

test('dedupes same url within batch', () => {
  const r = RSSLib.parseSubscriptionLines('a###https://a.com/feed\nb###https://a.com/feed');
  assert.strictEqual(r.ok.length, 1);
  assert.strictEqual(r.invalid[0].reason, '重复地址');
});

test('splits only on first ###', () => {
  const r = RSSLib.parseSubscriptionLines('a###https://a.com/feed?x=1###2');
  assert.strictEqual(r.ok.length, 1);
  assert.strictEqual(r.ok[0].name, 'a');
  assert.strictEqual(r.ok[0].url, 'https://a.com/feed?x=1###2');
});

test('dedupes url variants (trailing slash, host case)', () => {
  const r = RSSLib.parseSubscriptionLines(
    'a###https://A.com/feed\nb###https://a.com/feed/\nc###https://a.com/feed'
  );
  assert.strictEqual(r.ok.length, 1);
  assert.strictEqual(r.invalid.length, 2);
  assert.strictEqual(r.invalid[0].reason, '重复地址');
});
