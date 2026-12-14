const test = require('node:test');
const assert = require('node:assert');
const { RSSLib } = require('../lib/debounce.js');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

test('debounce runs trailing call once after burst', async () => {
  let calls = 0;
  const fn = RSSLib.debounce(() => { calls++; }, 30);
  fn(); fn(); fn();
  assert.strictEqual(calls, 0);
  await sleep(60);
  assert.strictEqual(calls, 1);
});

test('debounce passes last-argument set to the trailing call', async () => {
  const seen = [];
  const fn = RSSLib.debounce((v) => { seen.push(v); }, 20);
  fn(1); fn(2); fn(3);
  await sleep(50);
  assert.deepStrictEqual(seen, [3]);
});

test('debounce resets timer on each call', async () => {
  let calls = 0;
  const fn = RSSLib.debounce(() => { calls++; }, 40);
  fn();
  await sleep(25);
  fn();
  await sleep(25);
  assert.strictEqual(calls, 0, 'should not fire mid-burst');
  await sleep(40);
  assert.strictEqual(calls, 1);
});
