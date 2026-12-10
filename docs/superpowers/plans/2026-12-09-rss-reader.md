# RSS 阅读器 Chrome 扩展 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建一个 MV3 Chrome 扩展：左键看未读前 10、右键进 Reader/设置页管理订阅、后台每 10 分钟抓取 RSS。

**Architecture:** 原生 JS + HTML/CSS，无构建工具。可脱离浏览器测试的纯函数（XML 解析、存储合并、裁剪）放在 `lib/` 下用 Node 内置测试做 TDD；浏览器相关（alarms、contextMenus、popup、reader UI）通过薄适配层调用这些纯函数，并以手动步骤验证。

**Tech Stack:** Chrome Manifest V3、原生 JS（ES Modules for lib + classic scripts for SW）、`chrome.alarms` / `chrome.storage.local` / `chrome.contextMenus` / `chrome.tabs`、Node 24 `node --test`。

**Spec:** `docs/superpowers/specs/2026-12-09-rss-reader-design.md`

## Global Constraints

- MV3（Manifest V3），原生 JS，无构建/打包工具，直接"加载已解压的扩展程序"可用。
- 权限：`storage`、`alarms`、`contextMenus`、`host_permissions: ["<all_urls>"]`。
- Service Worker 无 `DOMParser`：解析必须在 `lib/parser` 内用正则/字符串实现，不依赖 DOM。
- 后台刷新 `chrome.alarms` `periodInMinutes: 10`，`onInstalled` 先跑一次。
- 左键弹窗：未读按 `pubDate` 倒序取前 10；点击开新标签并标 `read=true` 实时移除。
- 右键菜单第一项"管理订阅" → 打开 `reader.html`。
- Reader 页：竖向 tab `Reader` / `设置`；Reader 左栏频道列表（名称+未读数，无"全部"聚合），右栏文章懒加载 20 条/批，点标题新标签开原文并标已读（不实时移除）。
- 批量录入：文本域每行 `名称###RSS地址`；逐条独立处理；结果提示"成功 N 条"并列出失败条目；重复 URL 跳过并单列。
- 订阅支持删除、重命名。
- 每频道只保留最近 200 条（按 `pubDate` 倒序）。
- 仅浅色主题；文案中文。
- 数据存 `chrome.storage.local`。
- 写入并发：读最新→改→写回；刷新合并以 storage 已读状态为准；不复活已删除 feed。
- 文章去重 id：guid/id → link → `title+pubDate` 哈希。

## Review Focus

- **非 RSS 输入**（HTML 错误页、纯文本、空响应）：解析器应返回"无条目"或抛可识别错误，绝不能把 HTML 当条目产出垃圾标题。
- **缺失/异常日期**（无 pubDate、时区怪异、非法字符串）：应回退到抓取时刻，不产生 `NaN` 排序。
- **编码/实体**（`&amp;`、`&#123;`、CDATA 标题）：标题应还原成可读文本，链接不应被实体破坏。
- **并发刷新 vs 标记已读**：刷新期间用户点开文章，刷新合并后该文章必须仍为已读。
- **单 feed 失败隔离**：一个 feed 网络错误/超时，不影响其他 feed 抓取与该批录入的其余条目。
- **200 条裁剪 vs 已读**：裁剪按时间保留最新，且已读状态不因裁剪丢失对被保留文章的影响。
- **重复 URL**：批量录入中同一地址重复出现，应只保留一条并计入"已存在跳过"。

---

## File Structure

```
manifest.json                       # MV3 清单
background.js                       # SW: alarms/contextMenus/抓取/存储读写（classic script，importScripts）
lib/parser.js                       # 纯函数: parseFeed(xml, fetchedAt) -> Article[]
lib/merge.js                        # 纯函数: mergeArticles(existing, incoming, limit) 保留已读+裁剪
lib/id.js                           # 纯函数: makeArticleId(...)、makeFeedHash(...)
lib/validate.js                     # 纯函数: parseSubscriptionLines(text) -> {name,url}[] 去重解析
popup.html / popup.css / popup.js   # 左键弹窗
reader.html / reader.css / reader.js# Reader + 设置页
icons/icon16.png / icon48.png / icon128.png
test/parser.test.js                 # node --test
test/merge.test.js
test/id.test.js
test/validate.test.js
package.json                        # 仅 test 脚本（type: module）
```

> 注：`background.js` 为 classic script（SW 默认），用 `importScripts('lib/parser.js','lib/merge.js','lib/id.js')`。为同时支持浏览器 `importScripts` 与 Node 测试，`lib/*.js` 采用 UMD 风格（末尾挂到 `globalThis`，同时 `module.exports`）——见 Task 1。

---

### Task 1: 项目骨架与测试脚手架

**Files:**
- Create: `package.json`
- Create: `lib/id.js`
- Create: `test/id.test.js`
- Create: `.gitignore`

**Interfaces:**
- Produces:
  - `globalThis.RSSLib.makeArticleId({guid, link, title, pubDate}) -> string`
  - `globalThis.RSSLib.makeFeedHash(url: string) -> string`

- [ ] **Step 1: Create package.json**

```json
{
  "name": "rss-reader-extension",
  "private": true,
  "type": "commonjs",
  "scripts": { "test": "node --test" }
}
```

- [ ] **Step 2: Add .gitignore**

```
node_modules/
```

- [ ] **Step 3: Write the failing test** `test/id.test.js`

```js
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
```

- [ ] **Step 4: Run test to verify it fails**

Run: `npm test -- --test-path-pattern=id`
Expected: FAIL（`Cannot find module '../lib/id.js'` 或 RSSLib 未定义）

- [ ] **Step 5: Implement `lib/id.js`**

要点：`makeArticleId` 依次用 guid、link，否则对 `title+pubDate` 做简单字符串哈希（djb2）；`makeFeedHash` 对 url 做同一哈希。文件采用如下 UMD 尾挂：

```js
(function (root) {
  function djb2(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return 'h' + h.toString(36);
  }
  function makeArticleId(a) {
    if (a.guid) return String(a.guid);
    if (a.link) return String(a.link);
    return djb2(String(a.title || '') + '|' + String(a.pubDate || 0));
  }
  function makeFeedHash(url) { return djb2(String(url)); }
  const lib = { djb2, makeArticleId, makeFeedHash };
  root.RSSLib = Object.assign(root.RSSLib || {}, lib);
  if (typeof module !== 'undefined' && module.exports) module.exports.RSSLib = root.RSSLib;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

测试文件改为 `const { RSSLib } = require('../lib/id.js');` 后，`RSSLib` 从 module.exports 拿到。确认导出可被 require 解构。

- [ ] **Step 6: Run test to verify it passes**

Run: `npm test`
Expected: PASS（id 测试全绿）

- [ ] **Step 7: Commit**

```bash
git add package.json .gitignore lib/id.js test/id.test.js
git commit -m "chore: scaffold extension project and id helpers"
```

---

### Task 2: 订阅录入行解析与去重 (validate)

**Files:**
- Create: `lib/validate.js`
- Create: `test/validate.test.js`

**Interfaces:**
- Consumes: `RSSLib.makeFeedHash`
- Produces:
  - `RSSLib.parseSubscriptionLines(text: string) -> { ok: {name,url}[], invalid: {raw,reason}[] }`
  - 规则：每行 `名称###RSS地址`；按 `###` 首次出现分割；名称/地址 trim；地址须以 `http://` 或 `https://` 开头且能 `new URL` 解析；同一 url（按 `makeFeedHash`）在本批内重复者只保留第一条，其余进入 `invalid` 且 reason 为 `'重复地址'`；同批内已有同名不合并（名称可重复）。空行忽略。

- [ ] **Step 1: Write the failing test**

```js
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
  const r = RSSLib.parseSubscriptionLines('a###b###https://a.com/feed');
  assert.strictEqual(r.ok[0].name, 'a');
  assert.strictEqual(r.ok[0].url, 'b###https://a.com/feed');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --test-path-pattern=validate`
Expected: FAIL（模块不存在）

- [ ] **Step 3: Implement `lib/validate.js`**

UMD 尾挂同 Task 1。`parseSubscriptionLines` 逻辑：
- `text.split(/\r?\n/)`，跳过 trim 为空的行。
- 无 `###` → invalid reason `'格式错误'`。
- `idx = line.indexOf('###')`；`name=line.slice(0,idx).trim()`，`url=line.slice(idx+3).trim()`。
- 名称空 → invalid `'名称为空'`。
- `new URL(url)` try/catch 且 protocol 为 http/https，否则 `'地址无效'`。
- 本批已见 `makeFeedHash(url)` → invalid `'重复地址'`。

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/validate.js test/validate.test.js
git commit -m "feat: parse and dedupe subscription input lines"
```

---

### Task 3: XML 解析器 (parser)

**Files:**
- Create: `lib/parser.js`
- Create: `test/parser.test.js`

**Interfaces:**
- Consumes: `RSSLib.makeArticleId`
- Produces:
  - `RSSLib.parseFeed(xml: string, fetchedAt: number) -> { title: string, articles: Article[] }`
  - `Article = { id, title, link, pubDate }`
  - `RSSLib.decodeEntities(str) -> string`
  - 支持 RSS 2.0（`<item>`/`<guid>`/`<link>`/`<pubDate>`）、RSS 1.0 RDF（`rdf:about`、`dc:date`）、Atom 1.0（`<entry>`/`<id>`/`<link href>`/`<updated>`/`<published>`）。
  - 非 XML（响应不含 `<rss`/`<feed`/`<rdf` 且不以 `<` 开头）→ 抛 `Error('not_feed')`。
  - 缺失/无效日期 → `pubDate = fetchedAt`。

- [ ] **Step 1: Write the failing test**

```js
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
  assert.strictEqual(r.articles[1].pubDate, 999); // bad date falls back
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --test-path-pattern=parser`
Expected: FAIL（模块不存在）

- [ ] **Step 3: Implement `lib/parser.js`**

要点：
- `decodeEntities`：替换 `&lt;&gt;&amp;&quot;&apos;` 及数字实体 `&#\d+;`/`&#x..;`。
- 去 CDATA：`<![CDATA[...]]>` 取内部。
- 取根判断：含 `<rss`、`<feed`、`<rdf:RDF` 之一，否则抛 `not_feed`。
- Atom：正则 `/ <entry[\s\S]*?<\/entry>/gi`；RSS/RDF：`/<item[\s\S]*?<\/item>/gi`。每条内取 `title`、`link`（Atom 取 `<link ... href="...">`，RSS 取 `<link>...</link>` 文本；RDF 取 `rdf:about` 作为回退 link）、`id`（guid / Atom id）、日期（pubDate / dc:date / updated / published）。
- 日期：`const d = new Date(raw); pubDate = isNaN(d) ? fetchedAt : d.getTime()`。
- 标题取 `decodeEntities` 后的首段文本，trim。
- `id = RSSLib.makeArticleId({guid: idText, link, title, pubDate})`。
- feed 标题：根下第一个 `<title>`。

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/parser.js test/parser.test.js
git commit -m "feat: regex-based RSS/Atom parser without DOMParser"
```

---

### Task 4: 文章合并与裁剪 (merge)

**Files:**
- Create: `lib/merge.js`
- Create: `test/merge.test.js`

**Interfaces:**
- Consumes: nothing（纯数组操作）
- Produces:
  - `RSSLib.mergeArticles(existing: Article+read[], incoming: Article[], limit=200) -> Article+read[]`
  - 规则：按 `id` 合并；existing 中的文章保留其 `read`，incoming 中出现的新 id 以 `read:false` 加入；同 id 以 incoming 的新 `title/link/pubDate` 更新但 `read` 沿用 existing；结果按 `pubDate` 倒序裁剪到 `limit`。

- [ ] **Step 1: Write the failing test**

```js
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --test-path-pattern=merge`
Expected: FAIL（模块不存在）

- [ ] **Step 3: Implement `lib/merge.js`**

UMD 尾挂。用 `Map` 以 existing 的 id 建索引（保存 read）；遍历 incoming 生成/更新；再用 incoming 中不在 existing 的补入；合并成数组，`sort((x,y)=> y.pubDate - x.pubDate)`，`slice(0, limit)`。

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/merge.js test/merge.test.js
git commit -m "feat: merge articles preserving read state with retention trim"
```

---

### Task 5: manifest 与后台抓取

**Files:**
- Create: `manifest.json`
- Create: `background.js`
- Create: `icons/`（16/48/128 占位 png）

**Interfaces:**
- Consumes: `RSSLib.parseFeed`、`RSSLib.mergeArticles`、`RSSLib.makeFeedHash`
- Produces（storage 结构）：
  - `feeds`: `{id,name,url,lastFetched,error}[]`
  - `articles`: `{ [feedId]: Article+read[] }`

- [ ] **Step 1: Create manifest.json**

```json
{
  "manifest_version": 3,
  "name": "RSS 快速阅读",
  "version": "0.1.0",
  "description": "快速扫一眼未读 RSS 文章",
  "permissions": ["storage", "alarms", "contextMenus"],
  "host_permissions": ["<all_urls>"],
  "background": { "service_worker": "background.js" },
  "action": { "default_title": "RSS 快速阅读", "default_icon": { "16": "icons/icon16.png", "48": "icons/icon48.png", "128": "icons/icon128.png" } },
  "icons": { "16": "icons/icon16.png", "48": "icons/icon48.png", "128": "icons/icon128.png" }
}
```

> 注意：popup 不在此设置 `default_popup`，因为左键要由 `chrome.action.onClicked` 触发打开 popup 窗口；改由 background 处理点击打开 popup（见 Step 3）。

- [ ] **Step 2: 生成占位图标**

Create 3 solid-color PNGs（16/48/128）。可用任意纯色方形；实现者生成最小有效 PNG 即可（例如用 Node 写 1x1 再复制，或放置占位）。确保路径与 manifest 一致。

- [ ] **Step 3: Implement `background.js`**

classic script 顶部：
```js
importScripts('lib/id.js', 'lib/parser.js', 'lib/merge.js');
```

必须实现：
- 常量 `REFRESH_MIN = 10`、`RETENTION = 200`。
- `async function getStorage(keys)` / `async function setStorage(obj)` 包装 `chrome.storage.local`。
- `async function refreshAll()`：读 feeds；对每个 feed `fetch(url, {cache:'no-store'})`，`await res.text()`；`RSSLib.parseFeed(text, Date.now())`；成功则 `articles[feed.id] = RSSLib.mergeArticles(existing, parsed.articles, RETENTION)` 并清 `error`；失败（网络/非 2xx/parse 抛错）记 `feeds[i].error` 且不动该 feed 已有文章。最后一次性写回 feeds 与 articles。**用 `Promise.allSettled` 隔离单 feed 失败。**
- `chrome.runtime.onInstalled`：创建 alarm（`chrome.alarms.create('refresh',{periodInMinutes:REFRESH_MIN})`）、创建右键菜单 `chrome.contextMenus.create({id:'manage',title:'管理订阅',contexts:['action']})`、调用一次 `refreshAll()`。
- `chrome.alarms.onAlarm`：name==='refresh' → `refreshAll()`。
- `chrome.contextMenus.onClicked`：info.menuItemId==='manage' → `chrome.tabs.create({url: chrome.runtime.getURL('reader.html')})`。
- `chrome.action.onClicked`：打开 popup 窗口：`chrome.windows.create({ url: chrome.runtime.getURL('popup.html'), type:'popup', width:360, height:480 })`。（因无 default_popup，左键触发此 handler。）
- **写并发保护**：`refreshAll` 写回前重新 `getStorage(['articles'])` 取最新已读状态再合并——即先按 feed 计算结果，再在最终写回前对所有受影响的 feed 用最新 storage 做一次 `mergeArticles(latest, computed, RETENTION)`，避免覆盖用户刚标记的已读。同时写入时跳过已从 feeds 删除的 feedId。

- [ ] **Step 4: 手动验证（浏览器）**

操作：chrome://extensions 开启开发者模式 → 加载已解压的扩展 → 检查 Service Worker 启动无报错；在浏览器 DevTools 的扩展 SW 控制台执行：先通过 reader 设置页加一条有效 feed（见后续任务）后，等待或触发刷新，确认 `chrome.storage.local` 中 `feeds`/`articles` 有数据、`error` 为空。
Expected: 无控制台报错；storage 有文章。

- [ ] **Step 5: Commit**

```bash
git add manifest.json background.js icons/
git commit -m "feat: MV3 manifest and background fetch/alarms/context menu"
```

---

### Task 6: 左键弹窗 (popup)

**Files:**
- Create: `popup.html`
- Create: `popup.css`
- Create: `popup.js`

**Interfaces:**
- Consumes: storage `articles`、`feeds`（用于显示频道名）；`chrome.storage.local`
- Produces: 点击条目后写回 `articles[feedId]` 中对应文章 `read=true`，并 `chrome.tabs.create` 打开 `link`。

- [ ] **Step 1: Create popup.html**

结构：`<div class="list">`，无数据时 `空状态` 文本"暂无未读文章"。引入 `popup.css`、`popup.js`。

- [ ] **Step 2: Create popup.css**

干净简洁：白底、系统字体、行高舒适、条目 hover 高亮、标题单行省略（`text-overflow: ellipsis`）。

- [ ] **Step 3: Implement popup.js**

- 读 `chrome.storage.local.get(['articles','feeds'])`。
- 扁平化所有 feed 的文章，筛 `read===false`，`sort((a,b)=>b.pubDate-a.pubDate)`，`slice(0,10)`。
- 渲染每条：标题（+ 频道名小字）。
- 点击条目：`chrome.tabs.create({url: article.link})`；读出该 `feedId` 数组，将该 `id` 的 `read=true` 写回；`window.close()`。
- 监听 `chrome.storage.onChanged` 可选（弹窗短暂，可不实现）。

- [ ] **Step 4: 手动验证**

操作：加载扩展→确保有未读→点扩展图标（左键）→弹窗显示最多 10 条→点一条→原文新标签打开→再次打开弹窗该条消失。
Expected: 行为符合。

- [ ] **Step 5: Commit**

```bash
git add popup.html popup.css popup.js
git commit -m "feat: left-click popup showing top 10 unread articles"
```

---

### Task 7: Reader 页面与设置页 (reader)

**Files:**
- Create: `reader.html`
- Create: `reader.css`
- Create: `reader.js`

**Interfaces:**
- Consumes: `RSSLib.parseSubscriptionLines`（录入解析）、`RSSLib.makeFeedHash`；`chrome.storage.local`；`chrome.tabs.create`
- Produces: 读写 `feeds`/`articles`；新增 feed 时立即抓取一次（调用与 background 相同的抓取逻辑——通过 `chrome.runtime.sendMessage({type:'addFeeds', lines})` 交给 background 处理，避免重复实现解析/抓取）。**需要给 background 增加 `onMessage` 处理 `addFeeds`**（本任务同时修改 background.js）。

- [ ] **Step 1: 给 background.js 增加 addFeeds 消息处理**

在 `background.js` 增加 `chrome.runtime.onMessage`：`msg.type==='addFeeds'` 时：对 `msg.lines` 用 `RSSLib.parseSubscriptionLines` 得 `{ok,invalid}`；对 `ok` 中每个（跳过与现有 feeds 同 url 者→计入 skipped）执行 `fetch`+`parseFeed`；成功者 push 到 feeds 并设置 articles[feedId]=mergeArticles([], parsed.articles, RETENTION)；失败者记入 `invalid`（reason 网络/解析失败）。最终写回并 `sendResponse({successCount, skippedCount, failures})`。返回 `true` 保持消息通道。

**Files:** Modify `background.js`。

- [ ] **Step 2: Create reader.html**

结构：左侧竖向 tab 区（`Reader` / `设置`）；`Reader` 视图：左栏频道列表 `#channels`，右栏文章列表 `#articles`（懒加载滚动容器）；`设置` 视图：文本域 `#bulk`（placeholder 示例 `名称###RSS地址`），按钮"导入"，结果区 `#import-result`，订阅列表 `#feed-list`（每项含名称输入、删除、重命名按钮）。

- [ ] **Step 3: Create reader.css**

两栏布局（tab 列 ~80px，主区 flex）；频道项显示名称+未读数徽标；文章项标题单行省略；简洁浅色。

- [ ] **Step 4: Implement reader.js**

- `render()`：读 storage，渲染 channel 列表（每频道 `name` + 未读数 = 该 feed `read===false` 数）。
- 选中频道：渲染该 feed 文章到 `#articles`，维护 `renderedCount`，初始 20；滚动到底 +20。
- 文章点击：`chrome.tabs.create({url})`；写回该文章 `read=true`（不重渲当前列表）。
- 设置 tab：导入按钮 → 收集 `#bulk.value` → `chrome.runtime.sendMessage({type:'addFeeds',lines: text.split(/\r?\n/)}, resp => 展示成功/跳过/失败列表)`。
- 订阅列表：加载 feeds；重命名（input 失焦或按钮）→ 更新 `feeds[i].name` 写回；删除 → 移除 feed 并 `delete articles[feedId]`（且不阻断，background 刷新会跳过已删除 feed）。
- tab 切换逻辑。
- 监听 `chrome.storage.onChanged` 重新渲染 channel 与文章。

- [ ] **Step 5: 手动验证**

操作：右键图标→管理订阅→打开 reader.html；设置 tab 粘贴 `测试###<有效feed>`→导入→看到"成功 1 条"；Reader tab 左栏出现频道与未读数，右栏文章可滚动加载 20/批；点文章开新标签。重命名、删除生效。
Expected: 全部符合；刷新后数据持久。

- [ ] **Step 6: Commit**

```bash
git add reader.html reader.css reader.js background.js
git commit -m "feat: reader page with channels, lazy articles, subscription management"
```

---

### Task 8: 端到端自检与 README 使用说明

**Files:**
- Create: `README.md`

**Interfaces:** none

- [ ] **Step 1: 全流程手动验证**

逐项核对 Review Focus 七条：贴一个 HTML 地址作 feed（应进失败列表）；贴无 pubDate 的 feed（文章可排序、不 NaN）；贴含 `&amp;`/CDATA 的 feed（标题正常）；点开一篇文章后立刻触发刷新（仍为已读）；贴多条含一个坏地址（其余成功、成功数正确）；同批重复地址（计入跳过）；超过 200 条来源（裁剪为 200 且最新保留）。

- [ ] **Step 2: Write README.md**

写明：如何加载解压扩展、左键/右键用法、录入格式 `名称###RSS地址`、刷新周期 10 分钟、数据本地存储。

- [ ] **Step 3: Run all tests**

Run: `npm test`
Expected: 全部 PASS。

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: usage README and final self-check"
```

---

## Self-Review

**Spec coverage：** 左键弹窗(T6)✓ 右键菜单(T5)✓ Reader/设置(T7)✓ 10 分钟刷新(T5)✓ 批量录入名称###地址+成功/失败(T2,T7)✓ 删除/重命名(T7)✓ 每频道 200 条(T4)✓ `<all_urls>`(T5)✓ 仅浅色(T6,T7 CSS)✓ 已读规则(T6,T7)✓ 去重 id(T1,T3)✓ 并发合并以已读为准(T5)✓ 无 DOMParser 正则解析(T3)✓。

**类型一致性：** `Article={id,title,link,pubDate,read?}` 贯穿 T3/T4/T6/T7；`RSSLib.parseFeed/mergeArticles/makeArticleId/makeFeedHash/parseSubscriptionLines` 命名一致。

**Review Focus 覆盖到测试：** 非 RSS→T3 `not_feed` 测试；坏日期→T3 fallback 测试；实体/CDATA→T3 测试；重复地址→T2 测试；200 裁剪→T4 裁剪测试；并发已读→T4 `not resurrect` + T5 手动；单 feed 失败隔离→T5 allSettled（手动验证在 T8）。裁剪 vs 已读在 T4 `keeps read state` 覆盖保留项已读。

**比例：** 计划含接口签名与关键测试值，未复写全部实现体，正文实现留实现者。
