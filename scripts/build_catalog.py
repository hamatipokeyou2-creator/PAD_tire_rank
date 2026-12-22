"""Build static catalog data and retain the 100px icon cells from the Japanese sprite sheets."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path

from PIL import Image

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--reuse-sheets", action="store_true", help="Reuse previously generated sheets without recompressing")
parser.add_argument("sources", type=Path, help="Directory containing the input JSON files, padmdb.js and sheets/")
args = parser.parse_args()
sources = args.sources
assets = Path(__file__).resolve().parents[1] / "dist" / "assets"
assets.joinpath("icons").mkdir(parents=True, exist_ok=True)


def load(name):
    return json.loads((sources / f"{name}.json").read_text(encoding="utf-8"))


def write(name, value):
    data = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    (assets / f"{name}.js").write_text(f"window.PAD_{name.upper()}={data};\n", encoding="utf-8")


def pack_sheet(path):
    page = int(path.stem.split("_")[1])
    destination = assets / "icons" / f"{page}.webp"
    reuse = args.reuse_sheets and destination.exists()
    output = None if reuse else Image.new("RGBA", (1000, 1000))
    with Image.open(path) as image:
        for slot in range(100):
            col, row = slot % 10, slot // 10
            x, y = col * 102, row * 102
            tile = image.crop((x, y, x + 100, y + 100))
            if tile.getchannel("A").getbbox() and output is not None:
                output.paste(tile, (col * 100, row * 100))
    if output is not None:
        output.save(destination, quality=92, method=4, exact=True)


with ThreadPoolExecutor(6) as pool:
    list(pool.map(pack_sheet, sorted(sources.glob("sheets/CARDS_*.PNG"))))

icon_ids = set()
for path in (assets / "icons").glob("*.webp"):
    if not path.stem.isdigit():
        continue
    page = int(path.stem)
    with Image.open(path) as image:
        alpha = image.getchannel("A")
        for slot in range(100):
            x, y = slot % 10 * 100, slot // 10 * 100
            if alpha.crop((x, y, x + 100, y + 100)).getbbox():
                icon_ids.add((page - 1) * 100 + slot + 1)

override_dir = sources / "individual"
for path in override_dir.glob("*.webp"):
    with Image.open(path) as image:
        if image.size != (100, 100):
            raise ValueError(f"Expected a 100px icon: {path}")
    (assets / "icons" / f"m{path.stem}.webp").write_bytes(path.read_bytes())
overrides = {int(p.stem) for p in override_dir.glob("*.webp")}
icon_ids.update(overrides)

monsters = load("monster_list_full")
skills = load("skill_list")
leaders = load("leader_skill_list")
tags = load("tags")["items"]
taggings = load("taggings")["monster"]
updated = load("last_modified").get("monster_list_full", "").split(" ")[0] if (sources / "last_modified.json").exists() else ""
collabs = {t["id"]: t["text"] for t in tags if t["category"] == 3}
# The source groups most original-game series with other category-0 labels.
series = {tag["id"]: tag["text"] for tag in tags
          if tag["category"] == 2 or 12 <= tag["id"] <= 61 or tag["id"] in (167, 168, 170)}
def positive_ids(value):
    values = value if isinstance(value, list) else [value]
    return [item for item in values if type(item) is int and item > 0]


def transformed_ids(skill):
    return set(positive_ids(skill.get("changeMonsterNo")))


transformations = set().union(*(transformed_ids(skill) for skill in skills.values()))
cards = []
missing = []
for key, monster in sorted(monsters.items(), key=lambda p: -int(p[0])):
    no = monster["no"]
    if not monster.get("name"):
        continue
    if no not in icon_ids:
        missing.append(no)
    tagged = taggings.get(key, [])
    attrs = [a or 0 for a in monster["attributes"]]
    skill_ids = positive_ids(monster.get("skill"))
    changes = any(transformed_ids(skills.get(str(skill_id), {})) for skill_id in skill_ids)
    form = ("equip" if monster["evolutionType"] == 5 or 49 in monster["awakens"] else
            "transformed" if no in transformations else "transform" if changes else "normal")
    cards.append([
        no, monster["name"], attrs, [t for t in monster["types"] if t], monster["rare"], form,
        tagged, [a for a in monster["awakens"] if a], monster.get("superAwakens") or [],
        (monster.get("synchroAwaken") or {}).get("awaken") or 0, skill_ids,
        monster.get("leaderSkill") or 0, 2 if no in overrides else int(no in icon_ids), changes
    ])
write("catalog", {
    "cards": cards, "collabs": collabs, "series": series,
    "updated": updated,
})
write("skills", {
    "active": {key: [value.get("name") or "", value.get("description") or "", value.get("minTurn")] for key, value in skills.items()},
    "leader": {key: [value.get("name") or "", value.get("description") or ""] for key, value in leaders.items()},
})
print(f'{len(cards)} characters, {len(cards)-len(missing)} icons')
print("Missing icons:", missing)
print("Forms:", Counter(c[5] for c in cards))
