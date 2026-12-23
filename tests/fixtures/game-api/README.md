# Official API and BATrace development capture

Both development apps and the real-data Electron smoke test load these responses into an isolated SQLite profile alongside the [local history](../real/README.md) and [BATrace archive](../batrace/offline/README.md). No game installation, replay folder, token or live API connection is needed to explore them. Forced refreshes also stay offline.

Development profiles keep a [request archive](../../../apps/server/src/dev/http-replay.ts) separate from the working cache. On refresh or cache miss the regular HTTP client receives a local response for the recorded method, origin, path and sorted query. Unknown requests fail offline. Set `BA_HTTP_TRACE=1` before launch to trace playback. Neither a recorded health snapshot nor timings from the local transport indicate current service availability.

Replay downloads use validated position and event projections. A projection does not exercise ZIP decompression. Use the [decoder fixture](../replay/README.md) for independent verification.

## Try the data

Run `pnpm dev:web`. Open the latest matches in the regular archive and choose Timeline → Loss map. The isolated profile adds two public version 1.5.0.1 matches to the 546 recorded games. One seat was drawn from the five players in both matches. The [development mapping](../../../apps/server/src/dev/archive-examples.ts) consistently gives JamesFlare (75402) the place of ReMonarch (254680). It applies only to parsed copies of the reports, summaries and deployment ownership in this development profile. Captured HTTP bytes, replay events and position projections remain unchanged.

| Example                                                             | What it exercises                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [#10267773](http://127.0.0.1:5174/#archive/match/10267773/timeline) | Baltiisk, 24:16. The local account played this match. The replay includes 480 deployments and 253 located losses.                                                                                                                                                                                              |
| [#10267198](http://127.0.0.1:5174/#archive/match/10267198/timeline) | Airport, 36:54. The replay includes 554 deployments and 293 located losses.                                                                                                                                                                                                                                    |
| [#10266722](http://127.0.0.1:5174/#archive/match/10266722/timeline) | Airbase, 30:00. The replay includes 551 deployments and 289 located losses.                                                                                                                                                                                                                                    |
| [#10205642](http://127.0.0.1:5174/#archive/match/10205642/timeline) | The full five-view replay. Its 770 deployments include 405 losses and 185 refunds. The cost/return plot includes 217 deployments with enemy kills and another 266 that were destroyed without a kill. Select the reversal at 23:03, inspect the contributor, then map the eight kills in happy8chimi's streak. |
| [#10205196](http://127.0.0.1:5174/#archive/match/10205196/timeline) | Oil refinery with a complete replay. The simulated account has 51 deployments and a 6,125-point destruction score.                                                                                                                                                                                             |
| [#10006426](http://127.0.0.1:5174/#archive/match/10006426/timeline) | The expired ZIP is supplemented by a verified saved game download. Baltiisk has 534 located losses, 179 returns, one friendly kill and 12,240 points in the H6 hotspot’s 1 km circle. In the kill report, search for `163785` to see a 395-point Su-57 and its two distinct 150-point victims at 04:06.        |
| [#10006836](http://127.0.0.1:5174/#archive/match/10006836/timeline) | Oil refinery. The cost/return plot includes 450 deployments, including 237 destroyed without kills. The recorded archive is missing. The player-by-time heatmap accounts for 379 real losses worth 48,565 points. A matching game download enables map positions on reload.                                    |
| [#9485138](http://127.0.0.1:5174/#archive/match/9485138/timeline)   | A match report exists but replay metadata returned 404. A local timeline must never appear.                                                                                                                                                                                                                    |
| [Players](http://127.0.0.1:5174/#players)                           | Search `Zola`, `8863`, `75402` or `steam:76561198107137733`. Open server statistics to inspect leaderboard identities, map results, countries and specialization usage.                                                                                                                                        |
| [Ban tracker](http://127.0.0.1:5174/#bans)                          | Compare `31462` (one flag), `432943` (two flags and a separate ban record) and `8863` (a successful zero). Counts reflect this capture only.                                                                                                                                                                   |

Use `Ctrl + Shift + .` to hide or restore the development launcher for screenshots. The other public examples remain accessible by match ID.

## Coverage and provenance

The manifest stores a separate API health snapshot from 2026-12-21. It covers 31 endpoints, including the two replay hosts checked with `HEAD`. It retains HTTP status codes without request identifiers or latency. Use `pnpm data:capture:game --refresh` to refresh it with the other samples.

The capture through 2026-12-22 has 641 results. Of these, 419 are successful, 218 are HTTP 404, three are HTTP 400 and one is HTTP 401. Failures retain the actual HTTP status and capture time. A request outside the recorded inventory raises an offline cache miss. Do not interpret either case as a zero value.

- Replay metadata requests cover every one of the 217 distinct local match IDs plus public examples. There are 15 successful metadata responses. Thirteen public streams account for 3,070 located losses. Two official stream responses are HTTP 404. A saved official ZIP adds 534 observations for #10006426, for a total of 3,604. Its checksum and projection are stored separately in `savedStreams` and `saved`. The original HTTP status remains unchanged.
- There are 25 original S3 reports, both example players' latest match feeds, 109 player lookups, 109 personal-statistics requests, 109 trace results, 11 paired user lookups, Steam and market ID examples, public rankings, map and country statistics, catalogs and the compatibility endpoints.
- `responses.json.gz` contains JSON responses, HTTP outcomes, and compact projections of the official ZIP stream. Trace captures retain only `traceCount`. Stream projections contain observed positions, sample age, selected tracks and refund timestamps. The original ZIPs, checkpoints, request credentials and local configuration are excluded. Public names and game identifiers remain real.
- `manifest.json` ties this data to the local snapshot, the compressed response checksum and individual source ZIP checksums. The loader verifies the recorded inventory and imports it transactionally. An incomplete or corrupt capture fails before it can leave a partial profile.

## Refreshing the capture

`pnpm data:capture:game` builds the decoder, reuses existing verified records and requests missing coverage. It contacts external services for missing entries. `--refresh-streams` refetches eligible public ZIPs for decoder changes. `--refresh` refetches the entire inventory. Only request a refresh when a new capture is intended. Requests are spaced out and interrupted captures can resume from `.test-data/game-api`. The separate `pnpm data:capture` command maintains the older BATrace corpus.

To include a verified game download, pass `--replay` once per file. Only a compact projection and the source SHA-256 are retained. Reimporting without the option preserves a saved projection if the official ZIP is still missing.

```powershell
pnpm data:capture:game --replay "$env:USERPROFILE\AppData\LocalLow\SteelBalalaikaStudio\BrokenArrow\Downloads\Replays\ru_fight_10006426.replay.zip"
```

The development apps also read matching official ZIPs at runtime from the current user's game download folder after an archive miss. The browser UI cannot provide an arbitrary path. Automated fixture services can omit this directory for isolated tests.

Review changes to the manifest and both regression suites before replacing a snapshot. Restart the desktop development app after replacing data. The browser development server watches the manifest and creates a new profile. See [API behavior](../../../docs/API.md), [capture script](../../../scripts/capture-game-api.mjs), [fixture loader](../../../apps/server/src/dev/game-fixtures.ts) and [offline regressions](../../game-fixtures.test.ts).
