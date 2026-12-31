import argparse
import gzip
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile


def member(archive, name, limit):
    entry = archive.getinfo(name)
    if entry.file_size > limit:
        raise ValueError(f"Replay member exceeds fixture limit: {name}")
    return json.loads(archive.read(entry))


def main():
    parser = argparse.ArgumentParser(description="Capture a local Broken Arrow replay model for offline development")
    parser.add_argument("replay", type=Path)
    parser.add_argument("--player", required=True, type=int, help="Local player ID verified against the game log")
    args = parser.parse_args()
    with args.replay.open("rb") as source:
        digest = hashlib.file_digest(source, "sha256").hexdigest()
        source.seek(0)
        with ZipFile(source) as replay:
            manifest = member(replay, "manifest.json", 256 * 1024)
            if manifest["formatVersion"] != 1:
                raise ValueError("Only replay format 1 is supported")
            metadata = member(replay, manifest["metadataPath"], 256 * 1024)
            stats = member(replay, manifest["replayModelPath"], 32 * 1024 * 1024)
    if stats["Id"] != metadata["fightId"] or str(args.player) not in stats["Details"]["FightStatistic"]["Data"]:
        raise ValueError("Replay fight ID or local player does not match")
    payload = gzip.compress(json.dumps({"metadata": metadata, "model": stats}, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), mtime=0)
    directory = Path(__file__).resolve().parents[1] / "tests/fixtures/replay"
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "model.json.gz").write_bytes(payload)
    data = {"version": 1, "fightId": str(stats["Id"]), "localPlayerId": str(args.player), "formatVersion": manifest["formatVersion"], "clientVersion": stats["ClientVersion"], "archiveSha256": digest, "sha256": hashlib.sha256(payload).hexdigest()}
    (directory / "manifest.json").write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    print(f"Captured #{stats['Id']} ({len(payload):,} compressed bytes) in {directory}")


if __name__ == "__main__":
    main()
