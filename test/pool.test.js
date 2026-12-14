const test = require('node:test');
const assert = require('node:assert');
const { RSSLib } = require('../lib/pool.js');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

test('runPool returns allSettled-style results in input order', async () => {
  const items = [1, 2, 3];
  const results = await RSSLib.runPool(items, async (n) => {
    await sleep(n === 2 ? 10 : 1);
    return n * 10;
  }, 2);
  assert.strictEqual(results.length, 3);
  assert.deepStrictEqual(results.map(r => r.status), ['fulfilled', 'fulfilled', 'fulfilled']);
  assert.deepStrictEqual(results.map(r => r.value), [10, 20, 30]);
});

test('runPool captures rejections without aborting others', async () => {
  const items = ['a', 'b', 'c'];
  const results = await RSSLib.runPool(items, async (x) => {
    if (x === 'b') throw new Error('boom');
    return x;
  }, 2);
  assert.strictEqual(results[0].value, 'a');
  assert.strictEqual(results[1].status, 'rejected');
  assert.strictEqual(results[1].reason.message, 'boom');
  assert.strictEqual(results[2].value, 'c');
});

test('runPool never exceeds concurrency limit', async () => {
  let active = 0;
  let maxActive = 0;
  const items = Array.from({ length: 10 }, (_, i) => i);
  await RSSLib.runPool(items, async () => {
    active++;
    if (active > maxActive) maxActive = active;
    await sleep(5);
    active--;
    return true;
  }, 3);
  assert.ok(maxActive <= 3, 'max concurrent was ' + maxActive);
  assert.strictEqual(maxActive, 3);
});

test('runPool handles empty input', async () => {
  const results = await RSSLib.runPool([], async () => 1, 4);
  assert.deepStrictEqual(results, []);
});
