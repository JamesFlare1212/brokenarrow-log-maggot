# Captured local game data

This user-authorized capture of Broken Arrow GameLogs and local SQLite data supports offline development, real-data smoke tests and service-backed UI tests.

## Local archive

- 296 logs (465,963,212 bytes) span June 2025 through December 23, 2026. Deduplicating 552 sessions yields 551 matches with 222 distinct FIDs and 329 local-only records. The logs include all 13 database matches and the [local replay fixture](../replay/README.md) match.
- SQLite retains 13 API reports, 600 players, account views, name histories, bans, map names and player snapshots. The 399 cache rows comprise 28 original entries plus 79 match and 292 player responses added in December.
- Matches without FIDs retain available rosters, durations, points and decks offline. The 2025 Airport case covers navigation, direct links, source notices, missing data and disabled remote actions in both languages.

### 2026 additions

- **October 31** added 14 logs and 42 matches, preserving 258 logs, tables, preferences and active account. Cases include startup-only logs and estimated durations. Four October 30 zombie scenarios had two or four players. One short match lacks points. Scenario names determine `pve` without BATrace. No winner was logged, so outcomes remain unknown.
- **December 4** added 21 logs with 47 distinct FIDs, 32 `match` and 41 `amatch` responses from local sources only. Match `9780938` spans two logs. The last match was [Oil refinery #10006836](http://localhost:5174/#archive/match/10006836) on December 1. Neither December 4 log contains a match.
  - The October archive covers 42 of 307 human participants. Local data adds 206 analyses and 23 profiles for 209 more (20 have both), plus 10 recent-match responses. Coverage reaches 251/307, including all ten players in each of `10006426` and `10006836`. The remaining 56 lack both records locally. Upstream availability is unknown.
- **December 22** preserved 293 logs and 340 cache rows, adding the December 19 startup log, three match analyses and 24 player analyses. Airbase #10266722, Airport #10267198 and Baltiisk #10267773 include the local account, official reports and replay projections.
- **December 23** added five matches. Kaliningrad #10285126, Parnu #10284876 and Dam #10284444 have full reports. Airport #10285048 and Airbase #10284395 have logs only and lack replay metadata.

## Privacy and verification

Keep original logs out of Git. Import reads approved tables in a read-only SQLite transaction, including committed WAL data. It preserves real names, IDs, deck names, ratings and selected preferences. Exclude browser profiles, cookies, login tokens, private headers, raw settings, migration JSON and absolute paths. Replace network addresses consistently with test addresses.

`snapshot.json.gz` holds portable rows and compact events. `manifest.json` records capture time, compressed SHA-256, source hashes, byte and line counts, event hashes and parser facts. Keep each version header and timestamp, including patch and test-channel suffixes. Earlier checksums exclude those two lines. Import requires identical match facts from full and compact logs. The [real-data tests](../../real-data.test.ts) verify checksums, map, roster, local identity, deck, points, mode, authoritative duration and archive deduplication.

## Offline profiles

`pnpm dev` runs Vite and Electron on port 5173 (`.test-data/real-dev/`). `pnpm dev:web` uses port 5174 (`.test-data/web-dev/`) with hot updates. Browser mode excludes directory selection, path changes, recording and update installation.

Each launch isolates SQLite, logs, decks and recordings. Background queries, sync and recording default to off. Only writable copies convert timestamps to the host time zone using paired local and UTC times on FID entries. Forced refreshes stay offline. Unrecorded requests fail locally.

- The [offline BATrace archive](../batrace/offline/README.md) supplies reports, profiles, analyses and recent games. Checksum-verified [historical responses](../batrace/history/README.md#upstream-medal-comparison) add titles and score labels without extra matches.
- The [official API and community flag capture](../game-api/README.md) includes 534 positions from a verified download for #10006426. Without a download, #10006836 shows all 379 losses by time and player. The local replay fixture serves only as a cross-check. Mapping the same seat to JamesFlare in #10205642 and #10205196 brings development and smoke profiles to 553 matches after scanning.
- **Replay a match** stages lobby, match and end events in a disposable empty profile. It uses the open match if its session and public stream are complete, otherwise the latest eligible match. Report requests return HTTP 404 for the first seven seconds after the match. **Awaiting report** is a separate UI preview.
- In `pnpm test`, `real-data`, `timeline-rpc`, `browser-dev` and `offline-ui` share a closed pre-scan template per run and source. Archive tests use fresh databases. UI tests select records via `tests/fixtures/ui.ts` and reject unconfigured RPC calls. CI fixture tests need neither a game installation nor network access.

## Update the corpus

Import defaults to the configured GameLogs directory and `%APPDATA%/broken-arrow-log-assistant/assistant.sqlite`. It leaves the application database and original logs unchanged.

### Local append

Back up both fixture files outside the source tree. Run `pnpm data:import --append-local` offline and skip both capture commands. Import verifies the entire existing log prefix and parser facts.

Only timestamp-named logs after the fixed archive's source prefix supply new FIDs (`match:<fid>`, `amatch:<fid>`) and roster IDs (`analysis:<id>`, `info:<id>`, `myMatches:<id>:10`). Exclude bots and spectators. Recent matches are capped at ten and never expand the inventory.

Snapshot entries and archived results, including failures, take precedence. Import rechecks missing keys in the local cache even without new logs. Only exact matches qualify. Never synthesize responses or HTTP evidence. With no additions both files remain byte-identical.

### Replace logs or the full snapshot

- `pnpm data:import --logs-only` re-extracts all logs and preserves tables, preferences and active account from an existing checksum-valid snapshot. Explicit `--logs` in this mode removes the need for a local application database.
- `pnpm data:import` replaces both database rows and logs. Both modes accept explicit sources.

```sh
pnpm data:import --logs-only --user-data "C:/path/to/app-data" --logs "F:/path/to/GameLogs"
```

### Network capture and checks

After either replacement, use these commands for a separately authorized refresh of the two network archives.

```sh
pnpm data:capture
pnpm data:capture:game
```

BATrace capture fills gaps and retains existing responses and unchanged shards. Compare the current API structure with [`compatibility.json`](../batrace/offline/compatibility.json) before replacing older captures.

After any update, review the diff, frozen counts and prefix checks. The [game API tests](../../game-fixtures.test.ts) require a metadata response for every FID in the local manifest. Recorded HTTP failures count. Local appends cannot fill missing API coverage. Run `pnpm check`, `pnpm format:check`, `pnpm smoke` and `pnpm smoke:real`.
