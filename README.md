# BARadar · 断箭蛐工具

<img src="apps/web/public/logo.png" width="80" height="80" alt="BARadar logo" />

BARadar 是本地 Broken Arrow 对局助手。它从 GameLogs 增量读取房间、队伍、地图、账号、卡组和对局记录，在 Windows 桌面显示，无需把日志上传到服务器。

## 功能

- **对局**　查看当前房间、上一局和按账号筛选的历史档案。可在战报中查看双方对照、个人复盘、交战关系和称号，或切换到同局的多个录像视角。没有比赛 ID 的旧对局仍可查看日志中的阵容、时长、点数和卡组。
- **官方回放**　时间线展示战局走势、单位存续、投入与战果、击杀结算和战损热力图。逐次交战需要官方回放。缺少坐标时按玩家和时段展示战损。
- **玩家**　按昵称搜索，或用游戏、Steam、market ID 查询官方资料。支持粗查、近期对局、调查羁绊、改名历史、全服统计和封禁追踪。蛆指数要求最近 12 场有效五人队排位，缺少本人、完整 MVP 或足够样本时不评分。BATrace 历史数据可能延迟数天，社区标记不会触发封禁提醒。
- **卡组**　备份与部署卡组，开局时自动覆盖唯一的「上一局卡组包」，换号时提醒。
- **外观**　支持中英文、跟随系统或单独设置明暗配色。偏好自动保存。侧栏可折叠、拖动调宽或双击复位。

**本地录像将在 4.10.0 退役。** 4.6–4.9 系列默认关闭录制，可录制所选显示器、系统声音和默认麦克风，支持 720–2160p、30–120 fps。自动选屏以开录时鼠标所在屏幕为准，质量分数越低画质越高。新录像保存为 MP4，请等保存完成再迁移目录。从 4.10.0 起停止录制和应用内播放，已有 MP4、WebM 会保留在原目录，可从「设置 → 本地录像文件」打开。官方回放时间线不受影响。

## Screenshots

以下截图来自浏览器开发版，展示当时的界面和[仓库样本](tests/fixtures/real/README.md)。

### Overview

![Overview showing recorded match metrics and waiting for game logs](docs/screenshots/overview.png)

### Match archive

![Match archive showing real match results and ELO changes](docs/screenshots/match-archive.png)

### Replay timeline

![官方回放中的关键转折、在场价值曲线和击毁记录](docs/screenshots/timeline.png)

### Player analysis

![Player analysis showing recorded player statistics and recent matches](docs/screenshots/player-analysis.png)

### Appearance settings

![Appearance settings showing theme modes and six palette pairs in light mode](docs/screenshots/appearance-settings.png)

## 开发

使用 Node.js 24 LTS（最低 24.15.0）和 [`package.json`](package.json) 指定的 pnpm。`pnpm install` 会安装对应版本的 Electron。

- `pnpm dev` 启动 Vite 和 Electron，通过沙盒预加载脚本和类型化 IPC 访问本地服务。
- `pnpm dev:web` 启动[浏览器开发版](http://127.0.0.1:5174/)。原生目录选择、真实录制和安装更新需要桌面版。

两种开发模式都使用独立可写副本。开发版与离线冒烟只回放已录制的请求，缺失时不访问公网。粗查可回退到已保存的摘要，仍缺失时标明未缓存。设置 `BA_HTTP_TRACE=1` 可查看请求命中情况。样本来源、隔离边界和 `data:import`、`data:capture` 用法见[真实数据说明](tests/fixtures/real/README.md)。

用 [Kaliningrad #10285126](http://127.0.0.1:5174/#archive/match/10285126/timeline) 查看完整时间线。可对比 [Baltiisk #10006426](http://127.0.0.1:5174/#archive/match/10006426/timeline) 的战损位置和 [Oil refinery #10006836](http://127.0.0.1:5174/#archive/match/10006836/timeline) 的无坐标视图。关闭「隐藏未知结果」可查看只有日志的对局。额外两场公开回放的开发账号映射见[离线 API 样本](tests/fixtures/game-api/README.md)。

`Ctrl + Shift + .` 切换开发工具。用「仓库样本 → 实战复演」在临时空档案中重放日志和战报重试，退出即丢弃该次改动。「等待战报」只预览结算延迟，关闭、重置场景或等待 10 分钟即可恢复。清空工作缓存不会删除录制库。

Web 组件使用 shadcn/ui 的 `ui-sdk-nova`（`@ui-sdk/react`）。在 `apps/web` 下运行 `pnpm exec shadcn add <组件名>`，遵循 [Tailwind 样式规范](docs/tailwind.md)和[连续圆角规范](docs/continuous-corners.md)。更新组件时保留项目已有的外观与交互。

| 命令                     | 用途                                            |
| ------------------------ | ----------------------------------------------- |
| `pnpm data:capture:game` | 联网补采缺失的官方和 BATrace API 响应           |
| `pnpm format:check`      | 检查格式                                        |
| `pnpm lint`              | 检查连续圆角、组件样式和文档链接                |
| `pnpm test:corners`      | 在 Chromium 实测四角一致性和嵌套间距            |
| `pnpm check`             | 单位数据、类型、界面规范、Vitest 和三个生产构建 |
| `pnpm test:ui`           | 在 Chromium 操作真实界面                        |
| `pnpm smoke`             | 验证真实 Electron、原生桥和窗口                 |
| `pnpm smoke:real`        | 在 Electron 中重放离线档案与时间线              |
| `pnpm smoke:recording`   | 用合成画面、音频验证编码和播放                  |
| `pnpm pack:desktop`      | 生成 Windows 解包目录                           |
| `pnpm dist`              | 生成 NSIS 安装包与便携版                        |

首次运行浏览器测试前执行 `pnpm exec playwright install chromium`，或设置 `BA_BROWSER_CHANNEL=chrome` 使用本机 Chrome。`BA_BROWSER_TEST_PORT` 指定独立测试端口。失败时查看 `.test-data/playwright/` 下的截图，或用 `pnpm exec playwright show-trace <path-to-trace.zip>` 打开追踪文件。

普通和真实数据冒烟只清理本次创建的临时目录，传 `--keep` 可保留它。录制冒烟使用合成信号，不采集桌面或麦克风。确认 Windows runner 支持 Electron 软件 AV1 编码和 MP4 播放后，可设仓库 Actions 变量 `BA_RECORDING_SMOKE=1`，将录制验收纳入打包条件。

## 持续集成

[完整验证](.github/workflows/check.yml)在 Windows 上并行执行应用检查和四组独立的浏览器测试。`pnpm test:ui --project=组名` 可单独运行 `corners`、`visual`、`replay` 或 `interaction`。新增测试默认归入交互组，圆角组禁用重试。分组清单合并后必须与未分组的完整清单逐项一致，每项只属于一组。

发布标签只复用本仓库 `main` 推送中同一提交的成功报告。报告缺失、过期或来源不明时重新验证。发布包始终从标签源码构建，更新文件和打包后的应用另行校验。

## 应用更新与发布

Windows 正式版自动检查 GitHub Releases，安装需用户确认。安装版支持应用内下载和校验，对局或录制中无法重启安装。便携版需退出后手动替换 EXE。开发与离线冒烟不检查更新，正式版可用 `BA_DISABLE_AUTO_UPDATE=1` 关闭检查。

[发布工作流](.github/workflows/build.yml)只在推送与根 `package.json` 版本一致的 `vX.Y.Z` 标签时发布稳定版，手动运行只生成产物。安装包、便携版、`latest.yml` 和 `.blockmap` 必须配套。验证真实升级需在隔离的 Windows 用户环境中从旧安装版升级。

## 请求与数据

- 战报、数值 ID 查询、近期对局和全服统计优先使用官方接口。BATrace 补充分析、昵称搜索、目录、标记和封禁。服务默认值见 [`app.config.json`](app.config.json)，请求合并、缓存、补给推算与缺失数据的处理见 [API 说明](docs/API.md)。
- 官方回放下载失效时，应用只读检查 `%USERPROFILE%\AppData\LocalLow\SteelBalalaikaStudio\BrokenArrow\Downloads\Replays`。支持 `fight_<局号>.replay.zip` 和 `ru_fight_<局号>.replay.zip` 等地区前缀，可在战损页「重新读取」。回放按需解析，只缓存分析所需的字段。
- 在「交战关系 → 后勤分工」中，斜纹线表示自用，双色线表示净缴获。隐藏自用量不影响队友收支。没有可用回放时保留战报收支，缺失值与零分开处理。
- 资料保存在 `broken-arrow-log-assistant` 用户目录的 SQLite 中。旧 JSON 先备份，再以事务导入，原文件保持不变。

## Optional anonymous analytics

Packaged online desktop builds send usage and diagnostic events to Aptabase only with consent. Page visits, visible subsections and RPC completions are counted separately. Subsections and replay availability use fixed categories only. No match, player, map or unit identifiers are included. Sessions are temporary and use no account hashes, installation IDs or persistent user tags. Disabling analytics cancels requests and clears the in-memory queue. Resource and long-task sampling requires foreground activity. Development, browser fixtures, offline mode and smoke tests do not send events. `BA_DISABLE_ANALYTICS=1` disables collection in packaged builds.

## English

BARadar is a Windows assistant for Broken Arrow match analysis, player history and deck backups. The interface supports Chinese and English. Local recording retires in **4.10.0**. Saved videos remain in their original folder and game replay timelines are unaffected. Run `pnpm install` and `pnpm dev` for offline desktop development. Run `pnpm check` to test and build.

## 致谢与参考

作者 Zola。游戏数据来自 Broken Arrow 官方服务与 [BATrace](https://dash.batrace.top/)，地图尺寸及目标点参考 [BAX](https://github.com/JohnJinHM/BAX)。第三方代码的来源和许可见 [Third-party notices](THIRD_PARTY_NOTICES.txt)。
