# 部署

[← README](../README.zh-CN.md#-部署)

这是需要**构建**的 Vite 项目：源码（`src/*.tsx`）不能直接发布，必须先 `npm run build`，再发布产物目录 `dist/`。
构建命令或输出目录留空，平台会把源码原样发布，页面是空白，Console 里报
`Failed to load module script ... MIME type of "application/octet-stream"`。

纯静态，不需要任何环境变量。`base: './'` + hash 路由，部署在根路径或子路径都能用。
`.node-version` 指定了 Node 22（Vite 8 需要 Node 20.19+ / 22.12+），两个平台都会读取。

两个平台都会在你推送到 `master` 时自动重新部署。

## Cloudflare Pages

1. Dashboard → **Workers & Pages** → **Create application** → **Pages** → **Connect to Git**，选择本仓库
2. **Set up builds and deployments** 页面：

   | 项目 | 填写 |
   |---|---|
   | Production branch | `master` |
   | Framework preset | `None`（或 `Vite`，效果一样，下面两项以手填为准） |
   | Build command | `npm run build` |
   | Build output directory | `dist` |
   | Root directory (advanced) | 留空。**只有**项目文件不在仓库根目录、而是在子目录（比如 `vcita/`）时，填这个子目录 |
   | Environment variables | 不需要。如果构建日志提示 Node 版本过低，加 `NODE_VERSION` = `22` |

3. **Save and Deploy**。构建日志里应该能看到 `vite build` 和 `✓ built in …`
4. 打开 `https://<项目名>.pages.dev`，应该看到"第一次打开"的二选一页面

`functions/api/tts.js`、`functions/api/gh.js` 会自动发布为 Pages Function（发音代理、GitHub 同步转发），不需要额外设置。发音代理连微软 Edge 的朗读服务，协议代码在 `shared/edgeTts.js`，构建时一起打包。

**已经用错误配置部署过**：项目 → **Settings** → **Builds & deployments** → **Build configuration** → **Edit**，按上表改好，
然后到 **Deployments**，对最新一次点 **⋯ → Retry deployment**。

## Vercel

1. Dashboard → **Add New…** → **Project** → 导入本仓库
2. **Configure Project** 页面：

   | 项目 | 填写 |
   |---|---|
   | Framework Preset | `Vite`（一般会自动识别） |
   | Root Directory | 仓库根目录；项目在子目录时选那个子目录 |
   | Build Command | `npm run build`（展开 Build and Output Settings 确认） |
   | Output Directory | `dist` |
   | Install Command | 默认（`npm install`） |
   | Environment Variables | 不需要 |

3. **Deploy**，完成后打开 `https://<项目名>.vercel.app`

`api/tts.js` 会自动发布为 Node 函数（发音代理：要连外部 WebSocket 并设请求头，Edge 运行时做不到），`api/gh.js` 发布为 Edge Function（GitHub 同步转发）。
Node 版本：项目 → **Settings** → **General** → **Node.js Version** 选 22.x（`.node-version` 通常已生效，这里确认一下）。

**改配置后重新部署**：项目 → **Settings** → **Build and Deployment** 改好后，到 **Deployments**，对最新一次点 **⋯ → Redeploy**。

## 部署后检查

| 检查 | 期望结果 |
|---|---|
| 打开站点 | 看到"第一次打开"二选一（空白页 = 没有构建，见上文） |
| 访问 `https://<站点>/api/tts?q=bonjour&tl=fr` | 浏览器播放或下载一段 mp3（发音代理正常）。开发者工具 → Network 里看响应头 `X-TTS-Engine`：`edge` = 微软神经语音；`google` = 微软拒绝了这个平台（或改了接口），正在用 Google 兜底，见 `shared/edgeTts.js` 开头的说明 |
| 访问 `https://<站点>/api/gh?p=/repos/<你>/<数据仓库>` | 返回 JSON（没带令牌时是 GitHub 的 404 / 401 信息，说明转发函数在工作）；返回网页说明函数没发布 |
| 添加页输入一个词 | 几秒内出现中文和英文翻译 |
| 设置 → GitHub 同步 → 检查并保存 | 显示仓库信息，没有报错 |

两个平台用的是同一份构建产物、同一个数据仓库，任选一个网址使用即可；另一个作为备用。
注意浏览器数据按**网址**隔离：`*.pages.dev` 和 `*.vercel.app` 是两份独立的本地数据，换网址使用时选"从 GitHub 数据仓库恢复"即可。

部署出去的站点只是一个空壳：数据只在你自己的浏览器和私有数据仓库里，别人打开网址看到的是空界面。
