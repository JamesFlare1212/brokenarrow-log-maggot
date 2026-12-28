# Captured local game data

This corpus comes from the user's authorized local Broken Arrow GameLogs and
application SQLite database. Names, player IDs, match IDs, deck names, and recorded
ratings remain real. The [offline BATrace archive](../batrace/offline/README.md)
adds match details and analyses, player information, analysis, and recent games.
Desktop development, browser development, and service-backed UI tests use the same
recorded sources. Keep the original game version header and timestamp in each
compact log. Preserve patch and test-channel suffixes. The pre-version archive
checksums cover the original event stream without these two header lines.

When a log pairs a local timestamp with a UTC match time on the FID line, the
development profile converts event timestamps to the host time zone in its
writable copy. This keeps log-only matches in order alongside official reports.
The captured snapshot and its checksums stay unchanged.

- 296 original logs totaling 465,963,212 bytes, from June 2025 through December 23, 2026.
- 552 parser sessions yield 551 archive matches with 222 distinct FIDs and 329 without a FID.
- The original database snapshot retains 13 API match archives, 600 players, account
  views, name histories, bans, map names, player snapshots, and its 28 API cache entries.
  The December increments add 79 match responses and 292 player responses from the local cache (399 rows in total).
- All 13 database matches and the separate replay FID also occur in the logs; the merged archive has 551 matches.

The October 31 expansion added 14 logs and 42 matches. The previous 258 logs,
database tables, preferences, and active account were preserved exactly. It also
covers startup-only logs, two- and four-player rosters, a short match without
points, and estimated durations where no authoritative network duration exists.

The December 4 local-only expansion adds 21 log files and 47 distinct FIDs. Match `9780938` spans two logs. The latest recorded game in that batch was [Oil refinery #10006836](http://localhost:5174/#archive/match/10006836) in the December 1 log; neither December 4 log contains a match. Of the 47 FIDs, 32 have a local `match` response and 41 a local `amatch` response. The 21 logs identify 307 distinct human participants. The fixed October archive already covers 42; local responses add 206 analyses and 23 basic-info responses for 209 more players (20 have both), plus 10 recent-match responses. A quick lookup can show a recorded analysis or basic info for 251/307, including all ten in both `10006426` and `10006836`. The remaining 56 have neither endpoint; a missing local response is not an upstream failure. No external endpoints were contacted.

The December 23 log adds five matches. Kaliningrad #10285126, Parnu #10284876 and Dam #10284444 have full reports. Airport #10285048 and Airbase #10284395 retain their logged details with no official metadata.

The December 22 increment preserves the previous 293 logs and 340 cached rows. It adds the December 19 startup log and the December 22 log with Airbase #10266722, Airport #10267198 and Baltiisk #10267773. The local cache adds three match analyses and 24 player analyses. All three games include the actual local account. Their official reports and replay projections are in the [game API capture](../game-api/README.md).

`snapshot.json.gz` stores portable database rows and extracted match events.
`manifest.json` records the capture timestamp, compressed SHA-256, original file
hashes, byte and line counts, event hashes, and frozen parser facts. Tests verify
the compressed snapshot and each log's map, roster, local identity, deck, points,
mode, and authoritative duration before replaying the full archive and deduplication.

The four October 30 zombie scenarios are classified as `pve` directly from their
recorded scenario names. Their outcomes remain unknown because no explicit winner
was logged. Golden parser facts include mode classification, and the real-data
regressions verify all four FIDs without relying on BATrace match availability.

All 329 records without a FID can be read through the local-detail service without
network access. The archive displays their saved roster, duration, total points,
and deck where recorded, with clear missing-data labels and disabled remote-only
actions. The captured 2025 Airport match also covers local list navigation, direct
links, source notices, and unavailable-action behavior in both UI languages.

Export reads only allowed game-data tables. Browser profiles, cookies, login
tokens, private headers, original settings, and migration JSON are excluded.
Absolute paths are removed and network addresses are consistently replaced with
test addresses. Event extraction parses both each complete original
log and its compact copy, then requires identical match facts. Original log files
remain on the user's machine and are never added to Git.

## Offline development and tests

```sh
pnpm test
pnpm dev
pnpm dev:web
pnpm smoke:real
```

Each development launch creates an independent writable profile under
`.test-data/real-dev/` or `.test-data/web-dev/`, containing extracted logs and SQLite.
Queries and force refreshes use recorded responses; missing endpoints report an
error. Background queries, synchronization, and recording are disabled by default.
Deck and recording paths point to the isolated copy. Changes affect only that
profile; restarting creates a new one.

In **Dev tools → Fixtures → Replay a match**, each run starts with an empty SQLite database and a private log directory. The server appends recorded lobby, match and end events to a log in stages. It prefers the open match when it has both a complete session and a recorded public stream, then falls back to the latest eligible match. The normal watcher, roster queries, report retries and archive use this profile. For the first seven seconds after the match, report requests receive a simulated HTTP 404. Exit to discard the run. The separate Awaiting report switch remains a UI preview.

The `real-data`, `browser-dev`, and `offline-ui` Vitest suites share a closed,
pre-scan template only within a test run and fixture source. Archive tests read
the extracted logs into fresh databases. Each writable profile gets its own
SQLite file and private log, deck, and recording directories.

`pnpm dev` starts Vite and Electron on port 5173. `pnpm dev:web` serves the same
real data through the browser development interface on port 5174, with hot updates.
Native directory selection, recording, update installation, and path changes are
unavailable in browser mode. UI unit tests select the needed records through
`tests/fixtures/ui.ts`; unconfigured RPC calls fail explicitly.

Development and real-data smoke profiles also seed the [official API and community flag capture](../game-api/README.md). The normal archive entry for #10006426 uses the official report, metadata and a separately verified download projection with 534 positions. The #10006836 entry uses the real time and player of each of its 379 losses when no matching replay download exists. The isolated profile adds #10205642 and #10205196 with the same simulated JamesFlare seat, for a total of 553 games after scanning. The [local replay fixture](../replay/README.md) serves only as an independent test oracle.

The sibling historical match and analysis captures are also checksum-verified and
loaded into development and real-data smoke profiles. They supply title and
score-label evidence without inserting additional archive rows. See the
[historical corpus and score-label rules](../batrace/history/README.md#upstream-medal-comparison).

## Update the corpus

For a **local-only, append-only** update, first save both fixture files outside the source tree, then run `pnpm data:import --append-local`. This mode uses the configured GameLogs directory and verifies the entire previous prefix (including parser facts) before reading any response. It considers only standard timestamp-named game logs after the fixed offline archive's source prefix: `match:<fid>`/`amatch:<fid>` for newly witnessed FIDs and `analysis:<id>`/`info:<id>`/`myMatches:<id>:10` for their log rosters, excluding bots and spectators. Recent matches are capped at ten and never expand the target inventory. Existing snapshot keys and all fixed-archive results, including errors, take precedence; the importer reads only missing keys by exact match in the read-only local database. It revisits gaps even if no logs were added and leaves both files byte-identical if nothing was found. It never synthesizes requests, responses or HTTP evidence. Skip both `data:capture` and `data:capture:game` for a local-only refresh.

For a separate network-authorized update of the BATrace and official API archives, run the following commands.

```sh
pnpm data:import --logs-only
pnpm data:capture
pnpm data:capture:game
```

`--logs-only` requires an existing checksum-valid snapshot. It preserves its
database tables, preferences, and active account, then extracts all current logs.
The default source is the GameLogs directory configured in the local application.
The BATrace capture command fills missing BATrace endpoints, retaining existing responses
and unchanged response shards. Review current API structure before deciding
whether older captures need replacement; the latest audit is recorded in
[`compatibility.json`](../batrace/offline/compatibility.json).

To replace both the database snapshot and logs from the current application:

```sh
pnpm data:import
pnpm data:capture
pnpm data:capture:game
```

The default database is `%APPDATA%/broken-arrow-log-assistant/assistant.sqlite`.
Explicit sources can be supplied with either import mode:

```sh
pnpm data:import --logs-only --user-data "C:/path/to/app-data" --logs "F:/path/to/GameLogs"
```

With `--logs-only` and an explicit `--logs` path, no local application database is
required; only the existing fixture and selected logs are read.

Import uses a read-only SQLite transaction, including committed WAL data, and
never changes the application database or original logs. After updating the
corpora, review the fixture diff and run `pnpm check`, `pnpm format:check`,
`pnpm smoke`, and `pnpm smoke:real`. CI uses the committed compact data and requires
neither a game installation nor network access.
