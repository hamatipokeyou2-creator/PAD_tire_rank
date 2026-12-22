"""Refresh only changed catalog inputs and icon sheets, then validate the static assets."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import sleep
from urllib.request import Request, urlopen

from PIL import Image

from version_assets import write_versions

root = Path(__file__).resolve().parents[1]
assets = root / "dist" / "assets"
icons = assets / "icons"
state_path = root / "scripts" / "source-state.json"
api = "https://api.github.com/repos/Mapaler/PADDashFormation"
database = "https://padmdb.rainbowsite.net/listJson"
frame_path = "images/CARDFRAME2.png"
sheet_pattern = re.compile(r"images/cards_ja/CARDS_(\d+)\.PNG")
tables = ("monster_list_full", "skill_list", "leader_skill_list", "tags", "taggings")


def download(url):
    request = Request(url, headers={"User-Agent": "PAD-Tier-Catalog-Updater"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=40) as response:
                return response.read()
        except OSError:
            if attempt == 2:
                raise
            sleep(attempt + 1)


def pack_frames(source):
    packed = Image.new("RGBA", (600, 300))
    with Image.open(source) as image:
        for row in range(3):
            for attribute in range(6):
                if attribute == 0 and row:
                    continue
                x = 102 * (attribute - 1 if attribute else 6)
                y = 104 * row
                tile = image.crop((x, y, x + 100, y + 100))
                if not tile.getchannel("A").getbbox():
                    raise ValueError(f"Missing attribute frame: {attribute}, {row}")
                packed.paste(tile, (attribute * 100, row * 100))
    packed.save(assets / "attribute-frames.png", optimize=True)


def check_assets():
    data = (assets / "catalog.js").read_text(encoding="utf-8").strip()
    cards = json.loads(data.removeprefix("window.PAD_CATALOG=").removesuffix(";"))["cards"]
    ids = {card[0] for card in cards}
    if len(cards) != len(ids) or len(cards) < 14000:
        raise ValueError("Unexpected catalog size or duplicate card IDs")
    if sum(bool(card[12]) for card in cards) < len(cards) * .99:
        raise ValueError("Catalog image coverage dropped below 99%")
    for path in ("catalog.js", "skills.js", "attribute-frames.png"):
        if not (assets / path).stat().st_size:
            raise ValueError(f"Empty asset: {path}")


def main():
    icons.mkdir(parents=True, exist_ok=True)
    old = json.loads(state_path.read_text()) if state_path.exists() else {}
    release = json.loads(download(f"{api}/branches/master"))["commit"]
    tree = json.loads(download(release["commit"]["tree"]["url"] + "?recursive=1"))
    if tree.get("truncated"):
        raise ValueError("Upstream Git tree was truncated")
    sources = {item["path"]: item["sha"] for item in tree["tree"]
               if sheet_pattern.fullmatch(item["path"]) or item["path"] == frame_path}
    sheets = {path: int(sheet_pattern.fullmatch(path)[1]) for path in sources if path != frame_path}
    if len(sheets) < 140 or frame_path not in sources:
        raise ValueError("Upstream icon directory or frame sheet is incomplete")
    raw = f"https://raw.githubusercontent.com/Mapaler/PADDashFormation/{release['sha']}"
    changed = [path for path, page in sheets.items()
               if old.get("images", {}).get(path) != sources[path] or not (icons / f"{page}.webp").exists()]
    frame_changed = old.get("images", {}).get(frame_path) != sources[frame_path] or not (assets / "attribute-frames.png").exists()
    last_modified = download(f"{database}/last_modified.json")
    catalog_state = json.loads(last_modified)
    with TemporaryDirectory(prefix="pad-tier-sources-") as temp, ThreadPoolExecutor(max_workers=12) as pool:
        staging = Path(temp)
        (staging / "sheets").mkdir()
        # Tag changes are not represented in last_modified.json. Always check the catalog input.
        table_jobs = [pool.submit(download, f"{database}/{table}.json") for table in tables]
        image_jobs = [pool.submit(download, f"{raw}/{path}") for path in changed]
        frame_job = pool.submit(download, f"{raw}/{frame_path}") if frame_changed else None
        for table, job in zip(tables, table_jobs):
            (staging / f"{table}.json").write_bytes(job.result())
        if json.loads(download(f"{database}/last_modified.json")) != catalog_state:
            raise RuntimeError("Catalog changed while downloading; rerun the update")
        (staging / "last_modified.json").write_bytes(last_modified)
        for path, job in zip(changed, image_jobs):
            (staging / "sheets" / Path(path).name).write_bytes(job.result())
        if frame_job:
            frame = staging / "frames.png"
            frame.write_bytes(frame_job.result())
            pack_frames(frame)
        subprocess.run([sys.executable, str(root / "scripts" / "build_catalog.py"), str(staging)], check=True)
    check_assets()
    write_versions()
    state_path.write_text(json.dumps({"images": sources}, indent=2, sort_keys=True) + "\n")
    print(f"{len(changed)} icon sheets refreshed from {release['sha']}")


if __name__ == "__main__":
    main()
