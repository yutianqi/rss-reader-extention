# 性能优化 TODO

> 生成于 2026-12-13，基于对当前代码的性能与稳定性分析。
> 优先级：P0（严重，建议尽快修复）→ P2（次要优化）。

## P0-1 存储读写放大：每次刷新触发 O(N²) 全量读取

- **位置**：`background.js:277-281`（onChanged → updateBadge）、`lib/store.js:45`（loadArticles 用 `get(null)` 全量读）、`lib/store.js:62-81`（saveArticlesBatched 逐频道 set）
- **问题**：刷新周期内 N 个频道逐个写入，每次 `set()` 触发一次 `storage.onChanged`，每次事件都调用 `updateBadge()` → `loadArticles()` 全量读取并反序列化整个存储。若 Reader 页面同时打开，其监听器（`reader.js:882-890`）同样每次全量读 + 全量重渲染。
- **影响**：50 个频道 × 200 篇 × ~600B ≈ 6MB 存储，一个刷新周期 ≈ 100+ 次 6MB 反序列化（约 600MB JSON 解析），每 10 分钟一次，CPU 持续高占用。
- **修复方案**：
  1. 给 `updateBadge` 加 300–500ms 尾部防抖（trailing debounce），一次刷新周期只结算一次。
  2. Reader 的 `storage.onChanged` → `reload()` 同样加防抖，合并批量事件。
  3. `updateBadge` 若只需未读数，可维护增量计数或只读频道级摘要 key，避免 `get(null)`。

## P0-2 refreshAll 并发无上限、fetch 无超时、无互斥锁

- **位置**：`background.js:57-120`（尤其 66-71 行 `Promise.allSettled` 并发抓取）
- **问题**：
  1. 所有订阅源同时发起请求，`res.text()` 使全部 feed XML 原文同时驻留内存，峰值内存 ≈ 所有 feed 原文之和。订阅 100+ 个全文 feed（单个可达数 MB）时可能把 SW 进程 OOM 杀掉。
  2. `fetch(feed.url, { cache: 'no-store' })` 无 AbortController 超时，服务器挂起时该周期永远不结束。
  3. 没有 in-flight 互斥标记，下个闹钟的 `refreshAll` 会与未完成的旧周期叠加，形成"崩溃→重启→再崩溃"循环。
- **影响**：SW 进程被反复 OOM 杀掉，Chrome 通知"扩展服务工作进程已崩溃"，扩展失效。
- **修复方案**：
  1. 加并发池（同时最多 4–6 个请求），逐批抓取。
  2. 每个请求加 `AbortController` 超时（如 30s）：`AbortSignal.timeout(30000)` 或手动 `setTimeout + abort()`。
  3. 加模块级 `refreshing` 布尔标记（或 Promise 锁），进行中则跳过本次闹钟触发。

## P0-3 收藏（starred）文章数量无上限，存储无限膨胀

- **位置**：`lib/merge.js:46-49`
- **问题**：`starred.concat(rest.slice(0, room))` —— starred 数组永远全量保留，不受 `max`（200）约束。长期使用后存储无限增长，P0-1 的全量读取随之越来越慢，恶性循环。
- **修复方案**：给 starred 单独设更高的上限（如 500），超出时按 `pubDate` 淘汰最旧的；或提供"收藏上限"配置项（与 README TODO 的设置项一起做）。

## P0-4 正则解析器在畸形/截断 feed 上可能 O(n²) 卡死 SW

- **位置**：`lib/parser.js:129`（itemRe）、`lib/parser.js:103`（withoutItems replace）
- **问题**：`/<(\w+:)?item[\s>][\s\S]*?<\/(\w+:)?item>/gi` 惰性匹配——若 feed 被截断（服务器返回不完整 XML，实际会发生）导致没有闭合标签，每个起始位置都要扫描到文本末尾，10MB 畸形 feed 会把 SW 单线程 CPU 完全占死。恶意 feed 也可故意构造此格式。
- **修复方案**：
  1. 解析前截断输入到上限（如 2MB），超出部分丢弃。
  2. 解析前做快速防御检查：统计 `<item`/`<entry` 开标签与 `</item`/`</entry>` 闭标签数量是否匹配，不匹配直接抛 `not_feed` 类错误拒绝解析。
  3. 长期方案：改用一次性手写 tokenizer（单遍扫描），替代多条全文正则。

## P1-1 每个用户操作都全量读取存储

- **位置**：`reader.js:202, 236, 333, 400`（toggleRead / toggleStar / markAllRead / openArticle）、`popup.js:30, 44, 49`（markRead / toggleStar / deleteArticle）
- **问题**：标记单条已读、收藏、删除等操作都调用 `RSSLib.loadArticles()` 全量读取，只为修改一条记录。
- **修复方案**：单频道操作改为只读该频道的 key：`chrome.storage.local.get('articles:' + feedId)`，写回也只写该 key。写入仍是逐频道 key，改动局部化即可。

## P1-2 SW 每次冷启动都全量读取存储

- **位置**：`background.js:283`（顶层 `updateBadge()`）、`background.js:45-55`
- **问题**：MV3 的 SW 频繁休眠/唤醒，每个事件（闹钟、消息、菜单点击）都可能唤醒 SW 并执行一次全量 `get(null)`。
- **修复方案**：与 P0-1 合并处理——badge 未读数改为增量维护，或把未读数摘要存成单独小 key，`updateBadge` 只读该 key。

## P1-3 selfChangeSkips 计数与事件数不配对，删除订阅触发多余 reload

- **位置**：`reader.js:775`（deleteFeed 内 `removeArticleKeys` 未包进 skip）、`reader.js:31-34`（saveArticlesSelf）
- **问题**：`deleteFeed` 里 `RSSLib.removeArticleKeys([feedId])` 会触发一次 `storage.onChanged`，但没有对应 `selfChangeSkips++`，导致每次删订阅额外触发一次全量 `reload()`（全量读 + 重渲染 + 界面闪烁）。
- **修复方案**：删除操作里对 `removeArticleKeys` 也走自增 skip 的封装；或把 skip 机制改为基于时间戳的忽略窗口（如忽略 100ms 内由自身写操作引发的事件），更健壮。

## P1-4 解析器循环内重复创建正则 + 死代码

- **位置**：`lib/parser.js:53`（`tagRe` 创建后从未使用）、`lib/parser.js:42-46`（firstTag 每字段编译新正则）
- **问题**：`attrOf` 的 while 循环每次匹配都 `new RegExp` 且 `tagRe` 是死代码；`firstTag` 对每条文章的 ~8 个字段分别编译正则，200 条 feed ≈ 1600+ 次正则编译。
- **修复方案**：删掉 parser.js:53 的死代码；把常用正则提升为模块级缓存（按 localName 建立正则字典），复用已编译对象。

## P2-1 订阅搜索每敲一键全量重建 DOM

- **位置**：`reader.js:868-871`（feed-search input 事件）→ `renderFeedList`（reader.js:609-627）
- **问题**：搜索框每输入一个字符，整个 feed 列表（每行含开关、按钮、事件监听器）全部重建。订阅多时输入有明显卡顿。
- **修复方案**：仿照 `channelRows` 的做法缓存行节点，重渲染时只更新文本/显隐与排序位置；或给 input 事件加 150ms 防抖。

## P2-2 未读计数遍历所有文章

- **位置**：`background.js:45-55`（updateBadge）、`reader.js:43-45`（unreadCount）、`reader.js:56-67`（collectStarred）
- **问题**：未读数和收藏列表每次都遍历全部频道的全部文章，与频道数 × 文章数线性相关。
- **修复方案**：合并入 P0-1 的摘要 key 方案（频道级未读数随写入维护）；`collectStarred` 可在数据层维护收藏索引。
