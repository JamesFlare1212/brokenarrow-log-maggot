# BARadar 游戏数据 API 参考

所有业务请求均为 `GET`。玩家与战报优先使用 Broken Arrow 官方服务，BATrace 补充官方缺少的字段和历史记录。**时间线只读取官方回放。** 日志和普通战报可以提供比赛 ID，不能生成单位出场、击毁、回收或位置事件。

| 功能     | 首选                                                                   | 其他来源和缺失处理                                                                                                              |
| -------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 对局详情 | 官方 S3 的原始战报                                                     | 官方回放的 `FightStatistic` → BATrace 战报 JSON → BATrace 网页。已有对局在刷新失败时可显示原记录和提示。                        |
| 时间线   | 官方 `/replay/{id}/meta`                                               | 缺少元数据时尝试公开 ZIP 的 `replay_model.json`。官方主机和镜像均失效后检查游戏下载目录。位置、轨迹和回收时刻仅来自同局回放流。 |
| 玩家查找 | 游戏 ID、Steam ID、market ID 用官方用户接口                            | 昵称走 BATrace 搜索。可输入 `id:8863`、`steam:76561198107137733` 或 `market:76561198107137733`。ID 全程按字符串传递。           |
| 玩家资料 | 官方 `user` 和 `personal` 提供身份、当前 ELO、等级、排位累计及支援统计 | BATrace 提供近期趋势、偏好、专精和风格等。官方用户不可用时保留 BATrace 资料与 HTML 回退。近期样本和排位累计分开显示。           |
| 最近对局 | 官方 `last_fights` 去重后取前 10 个 ID，每次至多并发补 3 场官方战报    | 缺少的战报按 ID 对齐 BATrace 最近对局。官方列表不可用时整个列表回退。                                                           |
| 全服统计 | 官方前 20 名、地图、阵营、国家和专精使用数据                           | 主接口失败时依次尝试下方兼容路径。BATrace 专精目录补名称。某一类失败不影响其他有效结果。                                        |
| 封禁追踪 | BATrace 全量封禁榜                                                     | 社区标记来自独立的逐人查询，单独存储、查询和展示。                                                                              |

缓存未过期时可直接使用已有结果，包括先前成功的回退响应。在线手动刷新绕过这些缓存。请求按服务、资源和刷新模式去重，失败不会把无效的响应写成新成功。正式版只向 BATrace 发送 BATrace 的客户端标识与私有请求头。官方 API、S3、R2 均使用固定主机，禁止跟随重定向，未发送 `partnerToken`。

入口见[请求路径](../apps/server/src/network/game-routes.ts)、[数据优先级](../apps/server/src/network/game-api.ts)、[排行榜与统计](../apps/server/src/network/statistics.ts)和[离线数据说明](../tests/fixtures/game-api/README.md)。

## API 健康检查

顶栏与设置共用[接口清单](../packages/contracts/src/health.ts)和[探测规则](../apps/server/src/network/health-probes.ts)。启动时及每 10 分钟检查常用接口。手动检查扩展到统计备选、目录和回放等路径，最多并发 4 项。替代标识取自公开玩家资料。仅在摘要确认回放已公开且到达开放时间后，以 `HEAD` 检查主站和镜像，不下载或验证压缩包正文。

每轮只汇总本轮实测和期间更新的业务请求。官方接口按路径模板合并，主站与镜像分开。未检查、兼容接口和单个资源缺失或回放访问受限不计入整体故障。主接口失败但网页回退成功时展示部分可用。缓存命中不更新在线状态，健康检查不写业务缓存。开发模式的仓库样本保留录制时的检测结果。实战复演中的检测经过本地 HTTP 回放，耗时与状态只反映本次离线请求。

## BATrace 业务接口

JSON 接口主机为 `https://bot.batrace.top`。下表列出业务请求；健康检查复用其中部分路径，不是另一套 API。

| 路径                                         | 用途                                                          |
| -------------------------------------------- | ------------------------------------------------------------- |
| `/api/players/search?q={query}&limit=20`     | 搜索玩家                                                      |
| `/api/players/info?stbid={id}`               | 玩家资料与累计统计                                            |
| `/api/players/matches?stbid={id}&limit=10`   | 最近比赛摘要；BARadar 未传 `offset`，BAX 也使用 `offset` 分页 |
| `/api/analysis/player?stbid={id}`            | 玩家分析                                                      |
| `/api/match?matchid={id}`                    | 完整战报                                                      |
| `/api/analysis/match?matchid={id}`           | 比赛分析                                                      |
| `/api/leaderboard/ban?limit=100000&offset=0` | 全量封禁榜，写入前校验完整性                                  |

2026-12-19 实测，`bot.batrace.top` 上原来的 `limit=500` 只返回 500 条，`total=5042`。改用 `limit=100000` 后一次返回 5,042 个不同的玩家 ID。同步要求 `offset=0`、`leaderboard` 非空、条数等于 `total`，且 ID 均为有效的正整数、互不重复。若服务端截断结果或校验失败，保留本地历史和上次成功同步时间。健康检查仍只取 1 条。

玩家资料和完整战报另有 **HTML 回退**：分别读取 `https://dash.batrace.top/player/{id}` 和 `https://dash.batrace.top/match/{id}`，不是 `bot` 主机的 JSON 接口。

核对实现：[请求主机和客户端标识](../packages/contracts/src/batrace.ts)、[玩家和战报客户端](../apps/server/src/network/client.ts)、[玩家搜索与封禁榜单](../apps/server/src/app.ts)、[健康检查](../apps/server/src/network/status.ts)。

### 社区标记与目录

主机同为 `https://bot.batrace.top`。

| 路径                       | 当前用途                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------ |
| `/api/players/{id}/trace`  | 读取非负整数 `traceCount`。明确的 0 表示本次查无标记，失败或异常值表示未知，保留上次成功值和失败时间。 |
| `/api/units`               | 仅为 BA-Units 未收录的单位补充 `id`、`hud_name`、`type`、`role`。目录基础价不参与回放价格计算。        |
| `/api/dek/specializations` | 将官方使用统计中的 ID 映射到 `specializations[].name`，未知项仍显示 ID。                               |

`community_traces` 与 `bans` 分表。标记不会触发封禁通知，也不会增加封禁人数。社区标记没有全量榜单，打开玩家资料、查询房间名单或手工输入 ID 时可更新。定期同步在已遇见和已标记玩家中优先检查最久未更新的 20 人，并发上限为 3。列表只展示已知正数，指定 ID 查询也能看到零次和失败状态。详见[标记服务](../apps/server/src/players/traces.ts)。

封禁和社区标记共用相遇判定。只有本地观测或历史相遇记录才计入相遇。已确认相遇但缺少时间的旧记录仍保留，查询玩家、同步封禁或标记均不会新增相遇。

来源：[BAX v1.0.1 请求代码](https://github.com/JohnJinHM/BAX/blob/f1aca73/crates/bax-batrace/src/client.rs)、[旧版客户端](https://github.com/JohnJinHM/BAX/blob/467a28c/crates/bax-batrace/src/client.rs)、[接口参考](https://github.com/JohnJinHM/BAX/blob/f1aca73/docs/reference/batrace-api.md)。

## Broken Arrow 官方数据

| 主机                               | 用途                                                                |
| ---------------------------------- | ------------------------------------------------------------------- |
| `https://api.brokenarrowgame.tech` | 查询玩家资料、近期比赛 ID、排行榜与统计。下文相对路径均以此为主机。 |
| `https://s3.brokenarrowgame.tech`  | 按比赛 ID 读取原始战报 JSON，路径为 `/fights/fight_{id}.json`。     |

未找到官方公开的 OpenAPI 规范。以下是匿名请求样本或社区客户端使用的路径，不是对鉴权、配额、历史保留或可用性的承诺。

### 战报、用户与统计

对局结束后，持有有效对局 ID 且结果未知的记录进入 10 分钟的战报等待期，PvE 和重开局除外。等待期间不受「隐藏未知结果」影响，账号和胜负筛选仍然生效。超时后恢复常规筛选，保留本地记录。

开启对局同步时，后台立即请求战报。若战报尚未就绪，依次等待 5、10、20 秒后重试，之后每 30 秒重试，直到取得结果或等待期结束。重试跳过旧缓存。实战复演使用相同的重试流程，所有请求都留在本地。

| 路径                                                     | 无令牌请求的结果                                                                                                        |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `/user/{id}`                                             | `8863` 返回 `200`，含 `id`、`name`、`steamId`、`marketId`、`lvl`、`rt`、`rk`、`rtgms`。                                 |
| `/user/{id}/last_fights`                                 | `8863` 返回 `200` 和 100 个字符串比赛 ID；不是比赛摘要，也不能据此推断支持分页。                                        |
| `/statistic/personal/{marketId}`                         | 使用上述玩家资料中的 `marketId` 返回 `200`，含 `statisticByLobbyType`、友伤击毁、占点、地图游玩次数和补给消耗等字段。   |
| `/statistic/topshort/{start}/{end}`                      | `/statistic/topshort/0/3` 返回 `200` 和 3 条排行榜记录，字段为 `place`、`id`、`elo`。                                   |
| `/statistic/matches/specs`                               | 返回 `200`，顶层字段为 `updateDate`、`data`。这是专精使用统计，不是专精目录。                                           |
| `https://s3.brokenarrowgame.tech/fights/fight_{id}.json` | `9227650` 返回 `200`，顶层含 `MapId`、`StartTime`、`EndTime` 和 `Data`；同次调查中，近期列表首项 `9953978` 返回 `403`。 |

列表里有比赛 ID，不保证能匿名读取对应战报；`403` 本身不能说明是对象不存在、需要令牌或尚未发布。跨源解析时也不能直接套用 BATrace 的 `matchInfo` 外层结构。

### 官方回放与逐单位击毁记录

以下 `{id}` 是比赛 ID。前两条路径使用 `https://api.brokenarrowgame.tech`，回放压缩包优先使用游戏回放主机，然后尝试 R2 镜像。请求方式参考 [BAX 录像客户端](https://github.com/JohnJinHM/BAX/blob/f1aca73/crates/bax-batrace/src/client/replay.rs)。

| 路径                                                                                | 实测结果                                                                                                                                                                               |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/replay/{id}`                                                                      | `10205642`、`10205196` 均返回 `200`，`isPublic=true`，含 `id`、`possibleTimeToDownloadReplay`、`mapId`、`duration`、`summary` 等。旧样本 `9227650`、`9953978` 返回 `404`。             |
| `/replay/{id}/meta`                                                                 | 上述两场公开比赛均返回 `200`，顶层为 `id`、`clientNames`、`summary`、`details`。分别有 405、230 条 `details.UnitDeaths`。旧样本 `9227650` 返回 `404`，详情为 `Replay meta not found`。 |
| `https://replays.brokenarrowgame.tech/replays/fight_{id}.replay.zip`                | 主下载地址。2026-12-19 测得 `10205642` 的 ZIP 与镜像内容相同，`10006426` 和 `10006836` 均为 404。                                                                                      |
| `https://pub-a42fc71ab912452e8518924f70e2d5b4.r2.dev/replays/fight_{id}.replay.zip` | `10205642` 返回 `200 application/zip`，完整下载 18,584,262 字节。压缩包共 49 个条目，含 `manifest.json`、`replay_model.json`、`stream/session.bin` 和检查点。                          |

下载 ZIP 前先核对摘要的 `id` 与请求一致、`isPublic=true`，若有开放时间则需已到达。样本 `10205642` 的开放时间为 `2026-12-17T16:28:03Z`。普通战报可读不保证有录像，以上样本无法确定保留期限。

只查询击毁事件时可直接读取 `/meta`。在 `details.UnitDeaths[]` 中用 `KillerNetId` 和 `VictimNetId` 查 `details.Units[netId]`，由 `ClientId` 获取所属玩家，再用 `InfoIndex` 查 `details.UnitInfos[index]` 的 `UnitId`、`Options`、`Cost`。两场样本的击毁双方均能关联到单位。另有 `details.FightStatistic` 提供比赛统计。

交叉验证时，`10205642` 的 `/meta` 中 `Time`（Unix 秒）和双方网络 ID 为数字字符串，ZIP 内 `replay_model.json` 的 `Details.UnitDeaths` 对应值为数字，外层字段大小写也不同。统一类型后，405 条事件的这三个字段按顺序逐条一致。

#### 回放口径与降级

- 对局版本取同局官方摘要、回放的完整 `ClientVersion` 或当前日志文件的 `Log: BrokenArrow v.`、`Version:` 标头。保留测试分支后缀，切换文件时清空版本，不按日期或相邻补丁猜测。新回放格式先用同版原包验证客户端版本和服务端构建时间，再登记到[版本表](../packages/shared/src/units/versions.ts)。
- 安装锁定的 [BA-Units 1.4.1](https://github.com/JamesFlare1212/BA-Units/releases/tag/v1.4.1) 和 [BA-icons 3.2.1](https://github.com/JamesFlare1212/BA-icons/releases/tag/v3.2.1) 后，离线执行 `pnpm data:units` 生成[来源索引](../packages/shared/src/units/sources.json)、单位目录和历史差量。两个库须对应同一图标版本、游戏构建、清单和数据摘要。`pnpm data:units --check` 校验生成结果、装配归属与实测价格，纳入 `pnpm check`。
- 数据表优先精确匹配，再按 BA-Units 的 `previous` 策略取最近的较早版本，正式服与测试服分开匹配。单位、配装和图标共用同一版本。黄色版本号表示单位与配装数据回退或缺失，悬停可查看来源。无更早兼容版本、测试分支无对应表或版本冲突时不估价。绝不使用未来版本补算历史数值。
- 先显示元数据能支持的视图，再补回放流。只解压格式 1 ZIP 的 `manifest.json`、`metadata.json`、`replay_model.json` 和 `stream/session.bin`，校验成员、长度、CRC、比赛身份、地图和时间。不把原始 ZIP、检查点或任意文件写入本地。传输上限为 JSON 16 MiB、ZIP 64 MiB。
- 服务器提供的两条公开下载路径共享同一缓存键。下载失效后，[下载目录读取器](../apps/server/src/replays/downloads.ts)只检查当前用户的 `AppData\LocalLow\SteelBalalaikaStudio\BrokenArrow\Downloads\Replays`，只读打开同局 `fight_<id>.replay.zip` 或带地区前缀的文件。文件必须为公开官方回放，并通过编号、地图、开局时间、总时长和全部击毁记录校验。明确私有、未开放或访问被拒绝时不继续读取。正在写入、损坏和不匹配文件均跳过。「重新读取」会重新扫描目录，浏览器接口不接受本地路径。
- 按对应目录的单位、配装槽和选项编号匹配改名、改型、后缀和参考加价。实际部署、击毁和战损价值始终取回放的 `UnitInfos.Cost`，参考价不覆盖战报和回放记录。
- 单位剪影只取单位分类，改型和配装图标按 BA-icons 的版本索引及选项匹配规则解析。多种弹药无法区分时使用通用图标，空挂点使用占位符。无法匹配所属单位的选项保留原始编号，不计算整组参考加价。
- 在场价值每秒记录双方实际配装价格的合计，部署时增加，被毁或回收时减少。缺少准确回收时刻的单位保留在明细中，曲线排除该次部署并注明数量。图上的转折点要求 90 秒内领先方互换，端点差距各至少 100 点，差值变化至少 500 点，且新领先方 30 秒后仍领先。高光包括玩家 60 秒内至少三次敌方击毁和单次部署高回报。
- 击毁记录按部署实例分组，也可按时间排列。同一秒击毁同型号单位仍是独立事件。未识别的击毁方保留为空，友伤不计战果。左、右分值分别表示攻击单位和被毁单位的配装价格。单位归属按部署玩家记录。
- 阵营配色默认按敌我区分（`teamColorScheme=relative`），蓝色表示己方，红色表示敌方。无法确定本地队伍时，以 Alpha 为参考方。按阵营代号配色（`fixed`）时，Alpha 固定为蓝色，Bravo 固定为红色。配色不影响队伍归属、交战矩阵视角或统计结果。切换复盘玩家不改变阵营配色。
- 交战矩阵只合计选中格内的直接交战。每条记录只计算一次，击毁和被击毁按参考方区分。切换记录筛选不改变选区的双方合计。
- 单位存续到被毁、回收或终场为止。官方回放归属于该单位的后续击毁仍按实际发生时刻计入战果，不延长存续。单卡在全场时间轴上局部放大短存续时段，放大时将离场后的击毁单独聚合。多单位对比始终共用线性时间轴。
- 净战果为时段内击毁敌军的价值减去自身在该时段被毁的配装价格，存活和回收不扣费。按相邻预设时段分段时，边界事件只计一次。不假设维护费。「投入与战果」统计所选时段内击毁过敌军或自身被击毁的部署。两种情况均满足时只计一次。零击杀且被毁的单位，其击毁价值为 0，净战果为负的配装价格。散点、零值分布、帕累托前沿、计数和坐标范围共用过滤结果。横纵轴均按所选刻度连续显示，保留符合条件的极端值。
- 热力图使用官方流中的 X/Z 坐标。仅在被毁记录和流中的击毁方及时间匹配时取最近一次观测，间隔超过 5 秒即排除。位置有采样误差。高斯平滑只影响颜色。高光默认用当前范围的峰值，普通筛选默认沿用全场刻度。切换线性与对数刻度不改变时间轴与地图坐标。
- 选圈按 X/Z 平面的地图实距计算，1 个回放坐标单位为 1 米。默认半径 500 米，步长 100 米，圆周计入战损。吸附以可见目标点的中心为准。标尺长度等于当前画笔直径，悬停预览与热点排名使用当前半径。热点以各格中最靠近损失价值加权中心的实际战损位置为圆心，各圈可能重叠，不能相加当作全场战损。
- 涂选按战损位置到笔画路径的最短距离统计，每笔保留落笔时的半径。以最后覆盖该位置的操作决定选入或擦除，重叠区域内每次损失只计一次。全选只统计当前筛选范围内有坐标的战损。
- 24 张游戏小地图、场景尺寸和取整目标中心来自 [BAX 地图资料](https://github.com/JohnJinHM/BAX/blob/f1aca730d7646dd027421289a11034a2172761b0/docs/validation/replay-map-assets.md)，由[参考数据脚本](../scripts/map-reference.mjs)提取。只有排位且目标数量匹配时才展示目标点。底图按场景宽高映射，X 向右、Z 向上。超出边界的飞机只扩展格网。地面轨迹取自实际观测，按叠加后的覆盖强度应用线性或对数刻度，选中单位单独高亮。切换刻度不改变战损位置或统计结果。
- 玩家时段热力图按每个被毁单位的部署者和官方击毁秒数分组。合计行、玩家行各用一个明确标注的峰值，区间边界只计一次。缺失坐标时自动使用该视图，底图仅供方位参考，不叠加推测位置。

实现见[回放服务](../apps/server/src/replays/timeline.ts)、[位置与回收读取](../apps/server/src/replays/positions.ts)、[单位关联](../packages/shared/src/timeline/index.ts)和[高光与曲线](../packages/shared/src/timeline/insights.ts)。

### 批量查询和兼容路径

下表列出 2026-12-19 离线采集时的匿名请求结果。非成功状态也有记录，可在开发环境复现。

| 路径                                                           | 使用方式及当次结果                                                                   |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `/user?ids={id1},{id2}`                                        | 排行榜按两人一组查询姓名和等级，200。批量结果缺失或 ID 不符时按人重试。              |
| `/user/{steamId}?steam=true`、`/user/{marketId}?market=true`   | 两种替代标识均返回 200，需核对响应中的对应字段。                                     |
| `/statistic/mapsrating`                                        | 地图场次，200。按 `sv_play_map_{id}` 对应的名称关联阵营统计。                        |
| `/statistic/matches/teamsides`、`/statistic/matches/countries` | 地图双方胜场和国家组合对局数，均为 200。                                             |
| `/statistic/mapdata`、`/statistic/specs`                       | 地图和专精统计备选，均为 404。                                                       |
| `/statistic/leaderboard/{count}`                               | `topshort` 失败后的排行榜候选，20 条时为 401。                                       |
| `/statistic/getRatingLeaderboard?limit={count}&offset={start}` | 第二个排行榜候选，20 条、偏移 0 时为 404。                                           |
| `/statistic/individualPlayerStats/{parameter}`                 | 最后尝试的候选，传 20 时为 400，参数语义仍未确认。仅接受带玩家 ID 和评分的有效记录。 |

**`partnerToken`** 是 BA Hub 可选的 HTTP 请求头，不是上述请求所用的凭据。BAX 的公开客户端未配置或发送该头；其申请方式、权限和配额影响均未确认。

来源：[BAX 兼容性实测](https://github.com/JohnJinHM/BAX/blob/467a28c/docs/validation/upstream-api-compatibility.md)、[BAX 上游适配器](https://github.com/JohnJinHM/BAX/blob/467a28c/crates/bax-batrace/src/client/upstream.rs)、[BA Hub 请求客户端](https://github.com/impossiblyprofane/ba-hub-unified/blob/a7e73fecfcb6dec5636ff54bc2340a2d2b1a49b3/backend/src/services/statsClient.ts)。
