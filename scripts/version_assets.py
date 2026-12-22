"""Write the small asset version manifest served with the editor."""
import hashlib
import json
from pathlib import Path

dist = Path(__file__).resolve().parents[1] / "dist"


def write_versions():
    assets = dist / "assets"
    files = [assets / name for name in ("catalog.js", "skills.js", "attribute-frames.png")]
    files.append(dist / "app.js")
    files.extend(sorted((assets / "icons").glob("*.webp")))
    versions = {
        file.relative_to(dist).as_posix(): hashlib.sha256(file.read_bytes()).hexdigest()[:16]
        for file in files
    }
    (dist / "asset-versions.js").write_text(
        f"window.PAD_ASSETS={json.dumps(versions, separators=(',', ':'))};\n", encoding="utf-8"
    )


if __name__ == "__main__":
    write_versions()
