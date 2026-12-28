# BARadar · 断箭蛐工具

<img src="apps/web/public/logo.png" width="80" height="80" alt="BARadar logo" />

BARadar 是本地 Broken Arrow 对局助手。它从 GameLogs 增量读取房间、队伍、地图、账号、卡组和对局记录，在 Windows 桌面显示，无需把日志上传到服务器。

## 功能

- **对局**：查看当前房间、上一局和历史档案；按账号筛选，从双方对照、个人复盘和交战关系查看战报与称号，或直接打开时间线和多个录像视角。逐次交战需要官方回放，缺失时仍可查看已有战报。没有在线 ID 的旧对局仍可查看本地保存的阵容、时长、点数和卡组，但无法按比赛 ID 查询战报和回放。
- **官方回放时间线**提供战局走势、单位存续、投入与战果、击杀结算和战损热力图。仅使用官方回放，缺少坐标时按玩家和时段展示战损。
- **玩家**：搜索玩家，查看粗查报告、最近对局、调查羁绊、改名历史及封禁追踪，可选封禁提醒。蛆指数需要最近 12 场有效五人队排位；缺少本人、完整 MVP 或足够样本时，不生成替代分数。可用游戏、Steam 或 market ID 查询官方玩家资料，在玩家查询页打开全服统计。BATrace 社区标记与封禁单独显示，只有封禁记录触发封禁提醒。BATrace 历史数据可能延迟数天。
- **卡组**：备份与部署卡组，开局时自动覆盖唯一的「上一局卡组包」，并在换号时提醒。
- **录像（即将退役）**：对局录像在 4.6–4.9 系列仍可使用，默认关闭。可录制所选显示器、系统声音和默认麦克风，支持 720–2160p、30–120 fps；质量分数越低画质越高。自动选屏使用开录时鼠标所在的显示器。新录像保存为本地 MP4；更换或迁移目录请等本次录像保存完成。从 **4.10.0** 起停止录制和应用内播放。已有 MP4、WebM 不会被删除，可从「设置 → 本地录像文件」打开原目录并使用本地播放器。此变更不影响游戏回放的时间线分析。
- **外观**：支持中英文、跟随系统或单独设置明暗配色。设置自动保存；侧栏可折叠、拖动调宽或双击复位。

## Screenshots

以下截图来自运行中的浏览器开发版，使用[仓库内录制的数据](tests/fixtures/real/README.md)。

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

使用 Node.js 24 LTS 和项目指定的 pnpm（版本见 [`package.json`](package.json)）。安装依赖时会安装对应版本的 Electron。

```sh
pnpm install
pnpm dev
```

`pnpm dev` 启动 Vite 和 Electron，通过 sandboxed preload 和类型化 IPC 访问本地服务。只开发前端时，运行 `pnpm dev:web`，在浏览器打开 `http://127.0.0.1:5174/`。

开发版「对局档案」新增五场本机对局。[Kaliningrad #10285126](http://127.0.0.1:5174/#archive/match/10285126/timeline)、[Parnu #10284876](http://127.0.0.1:5174/#archive/match/10284876/timeline) 和 [Dam #10284444](http://127.0.0.1:5174/#archive/match/10284444/timeline) 含完整回放。Airport #10285048 和 Airbase #10284395 仅有日志，关闭「隐藏未知结果」可查看。

12 月 22 日的对局包括 [Baltiisk #10267773](http://127.0.0.1:5174/#archive/match/10267773/timeline)、[Airport #10267198](http://127.0.0.1:5174/#archive/match/10267198/timeline) 和 [Airbase #10266722](http://127.0.0.1:5174/#archive/match/10266722/timeline)。三场均可离线查看官方战报、时间线和战损热力图。

另保留两场 1.5.0.1 公共回放，[NuclearLenin #10205642](http://127.0.0.1:5174/#archive/match/10205642/timeline) 和 [Oil refinery #10205196](http://127.0.0.1:5174/#archive/match/10205196/timeline)。两场都将同一名随机选中的参赛者映射为 JamesFlare，身份只在开发副本中替换。

继续打开 [Baltiisk #10006426](http://127.0.0.1:5174/#archive/match/10006426/timeline) 或 [Oil refinery #10006836](http://127.0.0.1:5174/#archive/match/10006836/timeline)，选择「时间线 → 战损热力图」。前者有已保存的官方回放，后者可以按时段查看 379 条战损。按 `Ctrl + Shift + .` 可以隐藏或恢复开发工具浮窗。参见[离线 API 响应清单](tests/fixtures/game-api/README.md)。

Web 组件使用 shadcn/ui 的 `ui-sdk-nova`（`@ui-sdk/react`），遵循[连续圆角规范](docs/continuous-corners.md)。新增组件时在 `apps/web` 下运行 `pnpm exec shadcn add <组件名>`。更新已有组件时保留项目的外观变体和交互。

两种开发模式都为真实样本创建隔离的可写副本，不修改本机应用数据库。浏览器开发服务在导入新样本清单后重建副本。刷新粗查使用已录制的官方和 BATrace 响应，原始响应不可用时可回退到已保存的玩家摘要；两者均缺失时标明未缓存，不会补造胜率或 K/D。浏览器不提供原生目录选择、真实录制和安装更新。开发工具可模拟房间、录制、加载和缓存过期状态；这些控件不进入正式版。样本来源、校验及 `data:import`、`data:capture` 的用法见[真实数据说明](tests/fixtures/real/README.md)。

打开「开发工具 → 仓库样本 → 实战复演」，从独立的空档案开始。上述六场有完整日志和回放的本机对局都能复演，打开对局详情后优先使用该场，缺少完整日志或回放时使用最近一场可用样本。点击「开始对局」后，雷达通过日志监听和离线请求查询双方玩家。点击「结束对局」后，档案先显示本地日志信息，战报暂时返回 404，约 15 秒后由后台重试补齐。退出复演会丢弃本次改动并恢复原页面。

开发模式按请求方法、主机、路径和查询参数回放已录制的响应。未收录的请求不会转到公网。可在启动前设置 `BA_HTTP_TRACE=1` 查看终端中的请求命中情况。关闭过期模拟后，在「仓库样本」中清空全部缓存只会清除当前开发副本的工作缓存，后续请求仍可从录制库重新加载。浏览器开发服务检测到服务端构建内容变更后会重新载入样本。

在「仓库样本」或「状态模拟」中开启「等待战报」，可预览当前对局的结算延迟。未打开对局详情时，使用最近一场已有胜负的对局。预览期间保留地图、时长和名单，隐藏结算数据及回放。关闭开关、重置场景或等待 10 分钟即可恢复原始样本。

| 命令                     | 用途                                      |
| ------------------------ | ----------------------------------------- |
| `pnpm data:capture:game` | 联网补采缺失的官方和 BATrace API 响应     |
| `pnpm format:check`      | 检查格式                                  |
| `pnpm lint`              | 检查连续圆角、组件样式和文档链接          |
| `pnpm test:corners`      | 在 Chromium 实测四角一致性和嵌套间距      |
| `pnpm check`             | 类型、界面规范、Vitest 回归和三个生产构建 |
| `pnpm test:ui`           | 在 Chromium 操作真实界面                  |
| `pnpm smoke`             | 验证真实 Electron、原生桥和窗口           |
| `pnpm smoke:real`        | 在 Electron 中重放离线档案与时间线        |
| `pnpm smoke:recording`   | 用合成画面、音频验证编码和播放            |
| `pnpm pack:desktop`      | 生成 Windows 解包目录                     |
| `pnpm dist`              | 生成 NSIS 安装包与便携版                  |

普通和真实数据 Electron 冒烟只清理本次创建的临时 profile；传 `--keep` 可保留它供诊断。在确认支持 Electron 软件 AV1 编码和 MP4 播放的 Windows runner 上，可将仓库 Actions 变量 `BA_RECORDING_SMOKE` 设为 `1`，使录制验收失败阻止打包。它使用合成信号，不采集桌面或麦克风；未启用时，发布流程不验证录制。

首次运行浏览器测试前执行 `pnpm exec playwright install chromium`；也可设置 `BA_BROWSER_CHANNEL=chrome` 使用本机 Chrome。设置 `BA_BROWSER_TEST_PORT` 可在指定空闲端口启动独立测试服务，不复用开发中的页面。失败时从 `.test-data/playwright/` 查看截图，使用 `pnpm exec playwright show-trace <path-to-trace.zip>` 打开追踪文件。

## 持续集成

[完整验证](.github/workflows/check.yml)在 Windows 上并行运行应用检查和四组浏览器测试。各组使用独立的可写测试数据，圆角组禁用重试。新增的浏览器测试默认进入交互组。四组的执行清单必须与未分组的完整清单逐项一致，每项只运行在一组中。单独复现时使用 `pnpm test:ui --project=组名`，组名为 `corners`、`visual`、`replay` 或 `interaction`。

发布标签只复用本仓库 `main` 推送中同一提交的成功验证报告。报告缺失、过期或无法确认来源时重新完整验证。发布包始终从标签源码构建，并独立校验更新文件和打包后的应用。

## 应用更新与发布

Windows 正式版自动检查 GitHub Releases，但不会自动安装。安装版支持应用内下载、校验和重启安装；对局或录制进行中不能重启安装。便携版只提示可用版本，需退出后手动替换 EXE。开发、离线冒烟不会检查更新；`BA_DISABLE_AUTO_UPDATE=1` 可关闭正式版更新。

稳定版通过推送与根 `package.json` 一致的 `vX.Y.Z` 标签发布；手动运行工作流只生成产物。安装包、便携版、`latest.yml` 和 `.blockmap` 必须配套提供。见[发布工作流](.github/workflows/build.yml)。本地冒烟不会替换已安装的应用；验证真实升级需在隔离的 Windows 用户环境中从旧安装版升级。

## 请求与数据

官方回放 ZIP 下载失效时，应用会只读检查 `%USERPROFILE%\AppData\LocalLow\SteelBalalaikaStudio\BrokenArrow\Downloads\Replays` 下的同局回放。支持 `fight_<局号>.replay.zip` 和 `ru_fight_<局号>.replay.zip` 等地区前缀。可在战损页「重新读取」。没有坐标时，只将真实损失按玩家和时段着色，地图仅显示游戏底图和能核对的目标点。单位和配装见 [BA-Units 1.4.1](https://github.com/JamesFlare1212/BA-Units/releases/tag/v1.4.1) 与 [BA-icons 3.2.1](https://github.com/JamesFlare1212/BA-icons/releases/tag/v3.2.1)。

战报、数值 ID 查询、近期对局及全服统计优先使用官方接口。BATrace 补充分析、昵称搜索、目录、标记与封禁。时间线和「交战关系 → 后勤分工」按需读取回放流。补给流向结合战报和回放推算，斜纹线表示自用，双色线表示净缴获。自用量可隐藏，不影响队友收支。缺少可用回放时保留战报收支。公开回放可用时会在内存中解析压缩包，本地只缓存分析需要的字段。数据口径、主机、兼容路径与失败处理见[API 说明](docs/API.md)。

独立请求可并发，相同缓存键与刷新模式的请求共享进行中的调用。缓存命中不发请求，在线手动刷新绕过缓存。开发和离线冒烟始终使用已录制响应。服务默认值见 [`app.config.json`](app.config.json)。

战报缺少队友间的补给字段时，按对局、玩家和队伍核对已缓存或已录制的官方回放。只补入有记录的数值，保留零值与未知值的区别。

数据保存在原 `broken-arrow-log-assistant` 用户目录的 SQLite 中；旧 JSON 先备份，再以事务导入，不修改原文件。

## Optional anonymous analytics

Packaged online desktop builds can send usage and diagnostic events to Aptabase only after consent. Sessions are temporary and do not use account hashes, installation IDs or persistent user tags. Events queue in memory; disabling analytics cancels requests and clears the queue. Resource and long-task sampling requires foreground activity. Development, browser fixtures, offline mode and smoke tests do not send events. `BA_DISABLE_ANALYTICS=1` also disables collection in packaged builds.

## English

BARadar is a local Broken Arrow assistant for match analysis, player history and deck backups. Match recording remains available through the 4.9 series and retires in **4.10.0**. Saved videos stay in their original folder; game replay timelines are unaffected. Run `pnpm install` and `pnpm dev` for the offline desktop development app; `pnpm check` runs regression tests and builds. The interface supports Chinese and English.

## 致谢与参考

作者 Zola。游戏数据来自 Broken Arrow 官方服务与 [BATrace](https://dash.batrace.top/)，地图尺寸及目标点参考 [BAX](https://github.com/JohnJinHM/BAX)。第三方代码的来源和许可见 [Third-party notices](THIRD_PARTY_NOTICES.txt)。
