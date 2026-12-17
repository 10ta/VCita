# <img src="docs/logo.svg" width="28" height="28" align="top" alt=""> VCita

[English](README.md) · **简体中文**

本机优先的法语表达间隔重复应用：在浏览器里运行，可同步到你自己的私有 GitHub 仓库。

![认读卡背面：句子里高亮的目标表达、意思、词频排名和固定分区](docs/assets/review.png)
*认读卡背面。界面是中文。*

在线使用：<https://vocabforge-dgx.pages.dev>。打开是空的，加进去的内容只存在你自己的浏览器里。

## 目录

- [为什么是 VCita？](#-为什么是-vcita)
- [亮点](#-亮点)
- [快速开始](#-快速开始)
- [使用](#-使用)
- [数据与隐私](#-数据与隐私)
- [部署](#-部署)
- [配置](#-配置)
- [工作原理](#-工作原理)
- [项目结构](#-项目结构)
- [开发](#-开发)
- [局限与路线](#-局限与路线)
- [文档地图](#-文档地图)
- [致谢](#-致谢)
- [许可](#-许可)

## 💡 为什么是 VCita？

一般的背词软件只考你认不认得一个词。备考写作和口语还要更多：知道什么场合用哪个表达，能连同正确的介词说出来，能和长得像的表达分清。VCita 以**表达**而不是单词为中心：一条笔记里有一个表达和它的例句，App 按需生成练这几种能力的卡片，用 FSRS 排期。

- ✅ 适合：一个人（中文母语、学法语），从自己的阅读、错题、批改过的作文里积累表达，希望词库带得走、托管不花钱。
- ❌ 不适合：多人共用或课堂词库、现成的课程内容、需要其他语言界面。这些请用 Anki。

## ✨ 亮点

- **一条笔记，多种卡**：认读、挖空、产出（把更朴素的说法改写成目标表达），以及给易混表达的辨析卡。
- **考的是整个表达**：同一套规则拦下只高亮了一部分（`faire l'impasse {{sur}}`）、提示泄露答案、辨析卡露出答案的卡；导入的卡包用同一套规则检查。
- **FSRS-6 排期**：常用词先学，新卡均匀穿插在复习里；也可以换回 SM-2。
- **离线数据撑起卡片背面**：用法、词源、词族、带 CEFR 级别的更朴素 / 更强说法、名词阴阳性和词尾规则。Lexique、Wiktionnaire、RL-fr、FLELex 随站点发布。
- **表达群**：背面回想"这个意思还能怎么说"，为写作练的。
- **不用账号、没有服务器**：浏览器里离线可用；可选同步到你自己的私有 GitHub 仓库。
- **不用操心的安全网**：每日快照和批量操作前快照，一键回退；两台设备复习了同一张卡后自动修正卡片状态。

## 🚀 快速开始

需要 Node.js 22（见 `.node-version`）。

```bash
git clone https://github.com/10ta/VCita.git
cd VCita
npm install
npm run dev
```

打开 http://localhost:5173，选 **直接开始（仅存本机）**。在 **添加** 页写一个表达、按回车，**复习** 里就出现一张认读卡。

## 🧭 使用

### 添加卡片

表达只写一次，例句直接写普通句子，表达会自动标出。给某句例句写一个更朴素的说法，它就成了一道产出题。输入时表单会给出 Wiktionnaire 的义项和例句、压缩好的词源和概念候选，点一下才填。批量导入每行一条笔记。

→ [docs/GUIDE.md › 加卡](docs/GUIDE.md#加卡)

### 复习

按 `空格` 看答案，`1`–`4` 评分。产出卡可以先写出答案，再逐词对照。背面是固定分区（用法、其他语境、词源、词族、替代说法、出处），位置永远不变。`?` 列出全部快捷键。

→ [docs/GUIDE.md › 复习](docs/GUIDE.md#复习)

### 整理词库

词库按问题筛选：标错部分、缺内容、可能易混、疑似重复、老是忘的、复习时标了 ⚑ 的，再用批量操作整组处理。导入时没过质量规则的笔记进 ⚑ 待修，改好之前不进复习。

→ [docs/GUIDE.md › 质量规则](docs/GUIDE.md#质量规则) · [整理词库](docs/GUIDE.md#整理词库)

### 多设备同步

设置 → GitHub 同步：建一个私有仓库和一个细粒度令牌，填进去，点 立即同步。其他设备连接同一个仓库，就能拿到同样的数据。

→ [docs/DATA.md › 连接 GitHub 数据仓库](docs/DATA.md#连接-github-数据仓库)

### 备份与回退

设置 → 数据：导出 `.json.gz` 备份；或者打开 **自动快照**，点 恢复到这里，把整个词库回退到那个时间点。

→ [docs/DATA.md › 无感的边界处理](docs/DATA.md#无感的边界处理)

## 🔒 数据与隐私

| 内容 | 存在哪 | 同步 |
|---|---|---|
| 笔记、卡片、复习记录、牌组、设置 | 浏览器 IndexedDB（`vcita`） | ✅ 到仓库的 `VCita/*.json.gz` |
| GitHub 仓库、分支、目录、令牌 | IndexedDB，仅本设备 | ❌（也不进备份） |
| 快照、音频缓存、查词缓存 | IndexedDB，仅本设备 | ❌ |
| 界面偏好、提醒时间 | `localStorage`，仅本设备 | ❌ |

- 没连仓库时是**本机模式**：功能全部可用，但数据只在这个浏览器里。App 会申请持久存储，并提醒你同步或导出。
- 令牌只要这一个仓库的 **Contents: Read and write**。细粒度令牌不能限定到目录，所以它能读整个仓库。吊销：GitHub → Settings → Developer settings → Fine-grained tokens。
- 会访问的网络：`api.github.com`，直连不通时走本站的 `/api/gh` 转发（同步）；Google 翻译和 MyMemory（意思）；经 `/api/tts` 的微软 Edge 神经语音，失败时用 Google TTS（发音）；`fr.wiktionary.org`（查词）。转发只转发请求，不存任何东西。

> [!WARNING]
> 浏览器数据按网址隔离：`*.pages.dev` 和 `*.vercel.app` 是两份数据。换了网址，用 从 GitHub 数据仓库恢复。

## 🚢 部署

Vite 静态构建，不需要环境变量。推送到 `master` 后两个平台都会重新部署。

### Cloudflare Pages

- 构建命令：`npm run build`
- 输出目录：`dist`
- `functions/api/tts.js`、`functions/api/gh.js` 自动发布为 Pages Function。

### Vercel

- Framework Preset 选 Vite，构建命令 `npm run build`，输出目录 `dist`。
- `api/tts.js`（Node 函数）、`api/gh.js`（Edge Function）自动发布。

### 验证

打开站点应该看到第一次打开的选择页。`https://<站点>/api/tts?q=bonjour&tl=fr` 应该返回一段 mp3，响应头 `X-TTS-Engine: edge`（是 `google` 说明微软拒绝了这个平台，正在用兜底）。空白页说明没走构建。

→ 一步步的设置和完整检查表：[docs/DEPLOY.md](docs/DEPLOY.md)

## 🔧 配置

没有环境变量，也没有配置文件。一切都在 App 里设置，改了立刻生效：

| 位置 | 内容 | 范围 |
|---|---|---|
| 设置 → 每日 / 出卡顺序 / 记忆算法 | 每日新卡数、出卡顺序、FSRS 目标保持率和参数 | 同步（`profile.json`） |
| 设置 → 界面 | 背面分区标题、阴阳性下划线、挖空首字母、添加页默认 | 同步 |
| 设置 → GitHub 同步 | 仓库、分支、数据目录（默认 `VCita`）、令牌、自动同步 | 本设备 |
| 设置 → 牌组 | 牌组和各自的语言 | 同步 |

每一项在 App 里都有说明和默认值。排期相关的选项详见 [docs/ALGORITHM.md](docs/ALGORITHM.md)。

## 🧠 工作原理

```mermaid
flowchart LR
  UI[React UI] --> DB[(IndexedDB<br/>notes · cards · logs)]
  DB --> Q[Queue + FSRS]
  DB <--> S[Sync engine]
  S <-->|Git Data API| GH[(Your private repo<br/>VCita/*.json.gz)]
  S -.->|fallback| R[/api/gh relay/]
  UI -.-> D[Offline dictionaries<br/>lazy, chunk-parsed]
  DB --> SN[(Local snapshots)]
```

- **笔记 → 卡片 → 复习记录** → 内容只写一次；每种卡都是同一条笔记的一个视图，改一条笔记就改好了它的所有卡。
- **记忆状态从复习记录重放** → 切换 FSRS / SM-2、换参数都不改数据；撤销只是打墓碑。
- **逐条"较新者胜出"，文件序列化确定** → 每次同步一个提交，Git 里的 diff 可读，不用跑服务器。
- **所有入口用同一套质量规则** → 编辑器、导入、词库筛选、卡包检查的判断永远一致。
- **静态数据优先于生成** → 替代说法、级别、词源、阴阳性都来自随站点发布的词典，卡片前后一致、离线可用。

→ 算法：[docs/ALGORITHM.md](docs/ALGORITHM.md) · 同步格式和边界情况：[docs/DATA.md](docs/DATA.md)

## 📁 项目结构

```text
.
├── src/
│   ├── schema/      # zod schemas (v2) and file migrations
│   ├── db/          # Dexie database, all writes, hooks, snapshots, merge repair
│   ├── quality/     # card quality rules and the import gate
│   ├── srs/         # FSRS-6 / SM-2, queue, forecast, relations (pure functions)
│   ├── sync/        # GitHub sync engine, file serialization, settings UI
│   ├── io/          # backup import/export, bulk import, LWW merge
│   ├── lib/         # time, speech, dictionaries (gender/, wikt/, alts/), etymology, concepts
│   ├── features/    # pages: review, library, add, frames, stats, settings; note form
│   └── ui/          # shared components, hotkeys, preferences
├── functions/api/   # Cloudflare Pages Functions: TTS proxy, GitHub relay
├── api/             # Vercel Functions: same two endpoints
├── shared/          # Edge read-aloud protocol and voice list, shared by the TTS proxies and the app
├── scripts/         # build the offline dictionary files; probe-voices.py regenerates the Edge voice list
├── tests/           # Vitest, incl. in-memory GitHub, audit, pack check, benchmark
└── docs/            # guide, algorithms, data & sync, deployment, data sources
```

## 🔨 开发

```bash
npm run dev         # dev server on http://localhost:5173
npm test            # unit tests
npm run build       # type check + production build into dist/
npm run check-pack  # VCITA_PACK=<pack.json> — check an import pack against the quality rules
npm run audit       # VCITA_EXPORT=<export> — run every rule over a full export
npm run fixme       # VCITA_EXPORT=<export> — list ⚑ flagged notes with their cards and related notes
npm run data-edit   # VCITA_DATA=<sync data folder> VCITA_EDIT=<edit.json> [VCITA_WRITE=1] — edit the synced data directly (fix notes, add notes, clip basket), checked against the quality rules
npm run bench       # VCITA_BENCH=1 — timings for answer, queue, sync serialization, parsing
```

发布：`./update.sh` 跑测试和构建，然后推送 `master`，两个平台自动部署。改动以补丁形式用 `git am -3` 打进来。改代码时的约定和不变量见 [AGENTS.md](AGENTS.md)。

## 🚧 局限与路线

- 界面只有中文；只有法语有词典支持（其他语言的牌组能用，只是没有这些附加内容）。
- 两次同步之间两台设备都改了同一条笔记时，整条较新的那边胜出，另一边改的字段会丢，没有提示。
- 还不是 PWA：不能装到桌面，手机上卡片背面偏长。

| 方面 | 状态 |
|---|---|
| 数据安全 | ✅ 每日快照和操作前快照，可回退；卡片状态修正；时钟偏差保护 |
| 质量规则进入口 | ✅ 编辑器、导入、词库、`check-pack` 用同一套规则 |
| App 内加卡 | ✅ Wiktionnaire 义项和例句、词源和概念候选 |
| 性能 | ✅ 复习页只算当前卡的记忆状态，页面拆出主包，词典分段解析，同步哈希缓存 |
| 移动端与离线（PWA） | 下一步 |
| 背面分层（先给答案，细节展开看） | 计划中 |
| 学习效果反馈（产出卡正确率趋势、重犯的错） | 计划中 |

## 📚 文档地图

- [docs/GUIDE.md](docs/GUIDE.md)：使用指南（中文），包括加卡、卡型、质量规则、复习、词库筛选、统计和完整功能清单。
- [docs/ALGORITHM.md](docs/ALGORITHM.md)：FSRS-6 和 SM-2 的细节、新卡顺序和额度拆分、分散积压。
- [docs/DATA.md](docs/DATA.md)：连接 GitHub、一次同步做了什么、文件布局、合并规则、快照和边界处理。
- [docs/DEPLOY.md](docs/DEPLOY.md)：Cloudflare Pages 和 Vercel 的逐步设置，以及部署后检查表。
- [docs/DATA-SOURCES.md](docs/DATA-SOURCES.md)：随站点发布的词典文件、怎么重新生成、各自的许可。
- [AGENTS.md](AGENTS.md)：给 AI 编码代理的命令、不变量和注意事项。

## 🙏 致谢

- [FSRS](https://github.com/open-spaced-repetition/fsrs-rs)：排期模型和参考实现。
- [Lexique 3](http://www.lexique.org)（CC BY-SA 4.0）和 Lefff（LGPL-LR）：词频、阴阳性、动词变位。
- [Wiktionnaire](https://fr.wiktionary.org)，经 [kaikki.org](https://kaikki.org) / wiktextract 提取（CC BY-SA 4.0）：近音词、同义词、词族、词源。
- [RL-fr](https://hdl.handle.net/11403/lexical-system-fr)（ATILF，CC BY 4.0）和 [FLELex](https://cental.uclouvain.be/cefrlex/flelex/)（CENTAL，CC BY-NC-SA）：替代说法和 CEFR 级别。

## 📄 许可

<!-- TODO: 仓库里还没有 LICENSE 文件；选一个代码许可（TimeEncre 用的是 MIT）并加上。 -->
代码还没有许可文件。随站点发布的词典数据沿用上游许可，见 [docs/DATA-SOURCES.md](docs/DATA-SOURCES.md)。
