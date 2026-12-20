# Independent replay validation sample

This directory holds the locally downloaded `ru_fight_10006426.replay.zip` model from game 1.3.0, format 1. It is used solely to cross-check the [official API capture](../game-api/README.md). Neither the development apps nor production seed a timeline from this file. The API capture combines recorded official metadata with positions and returns decoded directly from that ZIP's session stream for [match #10006426](http://127.0.0.1:5174/#archive/match/10006426/timeline) in browser development.

`model.json.gz` preserves the game-produced metadata, loadout records and unit deaths. The manifest pins the source ZIP and fixture SHA-256 hashes. The source ZIP, binary stream, checkpoints, local logs and credentials are excluded. The local account ID was verified against the game log. The [regression test](../../game-fixtures.test.ts) compares all 534 event times and both network IDs against the official response, allowing for different number encodings.

To replace this independent sample with Python 3.11 or later, verify the local account ID in the match log and run the importer with the corresponding file.

```sh
python scripts/import-replay-fixture.py "path/to/ru_fight_10006426.replay.zip" --player 75402
```

Update the cross-checks and the corresponding official sample together.
