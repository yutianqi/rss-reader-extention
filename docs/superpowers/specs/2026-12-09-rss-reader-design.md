# RSS 阅读器 Chrome 扩展 — 设计文档

日期：2026-12-09
状态：已评审，已定稿

## 1. 意图与目标

做一个轻量的 Chrome 扩展，让用户能**快速扫一眼有没有新文章**。核心诉求是"新文章"的快速感知，而非深度的阅读器体验。

成功的样子：
- 点一下图标就能看到未读的最新文章（最多 10 条），点开即读原文、从未读中消失。
- 右键能进一个订阅管理 / 浏览页面，能管理订阅、按频道浏览全部文章。
- 后台每 10 分钟自动抓取一次，用户无需手动刷新。

## 2. 用户场景

1. **扫一眼**：鼠标左键点扩展图标 → 弹出小窗显示未读文章（最多 10 条）→ 点一条文章标题 → 原文在**新标签页**打开 → 该文章从未读中移除。
2. **浏览全部**：鼠标右键点扩展图标 → 菜单第一项"管理订阅" → 打开扩展内的 Reader 页面 → 左侧频道列表（名称 + 未读数），右侧该频道的文章（懒加载，每批 20 条，滚动继续加载）→ 点文章标题在新标签页打开原文。**点开后文章即标记为已读**（列表当前不实时移除，切换/刷新后反映）。
3. **管理订阅**：在 Reader 页面的"设置" tab 中录入/删除/重命名订阅。

## 3. 目标 / 非目标

**目标**
- 左键弹出未读列表（最多 10 条），点击即读、移出未读。
- 右键菜单："管理订阅" → 打开 Reader 页面。
- Reader 页面：左侧 Reader / 设置竖向 tab；Reader 内左频道列表、右文章列表，懒加载 20 条/批。
- 批量录入订阅，格式每行 `名称###RSS地址`。
- 删除、重命名订阅。
- 后台每 10 分钟自动抓取。
- 原生 JS + HTML/CSS，无构建工具，直接"加载已解压的扩展程序"即可用。
- 数据存本地（chrome.storage）。

**非目标**
- 不做账号 / 云同步。
- 不做正文抓取、内置全文阅读（点开即跳原文）。
- 不做 OPML 导入导出（除非日后需要）。
- 不做复杂分类、标签、搜索。
- 不做图标角标未读数（可列为未来可选增强）。

**反目标（即使"能用"也算失败）**
- 左键弹出慢、卡顿、要先等刷新。
- 一个无效 feed 拖垮整批录入或整个抓取流程。
- 界面花哨、信息密度低，违背"快速扫一眼"。

## 4. 约束

- Chrome MV3（Manifest V3）。
- 后台刷新用 `chrome.alarms`，`periodInMinutes: 10`（MV3 下 Service Worker 可能被休眠，alarms 可唤醒）。
- 抓取用 `fetch` 解析 RSS/Atom 的 XML。
- 权限：`storage`、`alarms`、`contextMenus`、`host_permissions: ["<all_urls>"]`（订阅源运行时才知，直接用 `<all_urls>`，安装即用，无运行时授权交互）。
- **解析器约束**：MV3 的 Service Worker 中没有 `DOMParser`。解析在 Service Worker 内完成，使用正则/字符串方式解析 RSS/Atom 的 XML（不引入需要 DOM 的库，无构建工具）。详见第 6.1 节解析说明。

## 5. 数据模型（chrome.storage.local）

```
feeds: [
  {
    id: string,            // 唯一 id
    name: string,          // 显示名称（用户录入或重命名）
    url: string,           // RSS 地址
    lastFetched: number,   // 时间戳
    error: string | null   // 最近一次抓取错误（可选）
  }
]

articles: {
  [feedId]: [
    {
      id: string,          // guid 或 link 或 hash
      feedId: string,
      title: string,
      link: string,
      pubDate: number,     // 发布/更新时间的毫秒时间戳
      read: boolean        // 是否已读
    }
  ]
}
```

- 文章按 `id`（优先 feed 的 guid/id，其次 link，再次 title+pubDate 的 hash）去重。
- 已读状态持久化在文章记录上。
- 抓取时合并：保留已读状态，新增未见过的文章。

## 6. 关键流程

### 6.1 后台刷新（alarms）
1. `chrome.alarms.create('refresh', { periodInMinutes: 10 })`，并在 `onInstalled` 时先立刻跑一次。
2. `onAlarm` 时：读取所有 feeds → 逐个 `fetch` + 解析 → 合并文章、保留已读状态 → 写回 storage。
3. 单个 feed 失败不影响其他；失败记入该 feed 的 `error`。
4. 抓取完成后更新左键弹窗与 Reader（通过 storage 变更事件或消息广播）。
5. **解析说明**：因 Service Worker 无 `DOMParser`，用正则/字符串解析 XML。需支持 RSS 2.0（`<item>`、`<title>`、`<link>`、`<guid>`、`<pubDate>`）、RSS 1.0 / RDF（`<item>` 内 `rdf:about`、`dc:date`）、Atom 1.0（`<entry>`、`<id>`、`<link href>`、`<title>`、`<updated>`/`<published>`）。`pubDate` 用 `new Date(...)` 解析常见格式，缺失/无效时回退到抓取时刻。文章 `id` 取 guid/id → link → `title+pubDate` 的哈希。需处理 XML 实体转义（`&amp;` 等）与 CDATA。若返回非 XML / HTML 错误页，判为失败。

**写并发**：popup、reader、后台 alarm 都会读写 `articles`。统一约定——所有写入以"读最新 → 修改 → 写回"进行，且"标记已读"只改对应文章 `read` 字段、不整表覆盖；刷新合并时**以 storage 中的已读状态为准**，避免并发刷新把刚读的文章改回未读，或复活已删除 feed 的文章。

### 6.2 左键弹窗（popup）
1. 读取所有文章，筛选 `read === false`，按 `pubDate` 倒序取前 10。
2. 每条显示标题（+ 频道名）。
3. 点击 → `chrome.tabs.create({url: link})`，将该文章 `read = true` 写回 storage，从列表移除。
4. 空状态：提示"暂无未读文章"。

### 6.3 右键菜单（contextMenus）
- `chrome.contextMenus.create({ id: 'manage', title: '管理订阅', contexts: ['action'] })`。
- 点击 → `chrome.tabs.create({ url: chrome.runtime.getURL('reader.html') })`。

### 6.4 Reader 页面（reader.html）
- 顶部或左侧竖向 tab：`Reader` / `设置`。
- **Reader tab**：
  - 左栏：频道列表，每项显示名称 + 未读数。按 key 逐个浏览（无"全部"聚合项）。
  - 右栏：选中频道的全部文章，按时间倒序，懒加载每批 20 条，滚动到底加载下一批。
  - 点文章标题 → 新标签打开原文，并将其标记 `read = true`（不实时移除当前列表项）。
- **设置 tab**：
  - 批量录入：文本域，每行 `名称###RSS地址`。提交后：
    - 逐条校验/抓取；成功写入 feeds 与初始文章。
    - 完成后提示"成功 N 条"，并列出失败条目（名称/地址 + 原因）。
  - 订阅列表：显示名称、地址，支持删除、重命名。

## 7. 交互与视觉

- 干净简洁、信息密度合适。仅浅色主题（不跟随系统深色）。
- 无多余动画，交互以"快"为先。
- 文案中文。

## 8. 边界与错误处理

- 无效/无法访问的 feed：录入时归入失败列表；刷新时记 error，不阻塞。
- feed 无文章 / 全部已读：空状态提示。
- 大量文章：Reader 懒加载缓解渲染压力；存储需注意配额（chrome.storage.local 默认 10MB，若装 `unlimitedStorage` 权限可解除，见待定项）。
- 重复录入同一 URL：去重策略（跳过 / 更新）见待定项。

## 9. 已确定的决策

**用户拍板：**
- host 权限：`<all_urls>`。
- 不做"全部"聚合视图，只按频道浏览。
- 文章保留：每频道保留最近 200 条，自动裁剪（不加 `unlimitedStorage`）。
- 仅浅色主题。
- 重复录入同一 RSS 地址：跳过，并计入失败/提示。

**我做的判断（builder 可据此实现）：**
- 解析用正则/字符串在 Service Worker 内完成（无 DOMParser）。
- 文章已读状态按文章 `id` 持久化，抓取合并时保留。
- 左键弹窗点击与 Reader 点击都标记已读；仅左键弹窗实时移除列表项。
- 批量录入逐条独立处理，一条失败不影响其他。
- 右键菜单用 MV3 `contextMenus` 的 `action` context。
- 写入并发以"读最新→改→写回"处理，刷新合并以 storage 已读状态为准。
- "重复跳过"针对 URL 相同者；批量结果中单列"已存在跳过"，与"失败"区分。
- 未读角标：不做（保持简单）。

## 10. 文件结构（建议）

```
manifest.json
background.js        # alarms、抓取、存储合并、右键菜单
parser.js            # RSS/Atom 正则解析（被 background 引用）
popup.html / popup.js / popup.css    # 左键弹窗
reader.html / reader.js / reader.css # Reader 与设置页
icons/               # 扩展图标
```

