"""Build the S1 citation index and PDF page previews from the read-only dataset.

Run from the repository root with the Python requirements and pdftoppm installed:
    python -m scripts.build_winter_storm_documents
"""

import json
import subprocess
from hashlib import sha256

from backend.import_dataset import DATASET_ID, DEFAULT_ROOT, SCENARIOS, parse_dataset_source, sources

SCENARIO = "SYN-2027-S1"
OUT = DEFAULT_ROOT.parents[1] / "web" / "src" / "app" / "winter-storm"


def build():
    paths = []
    records = {}
    pages = OUT / "pages"
    pages.mkdir(exist_ok=True)
    for source in sources(DEFAULT_ROOT, SCENARIO):
        if source.disposition is not None or source.path.is_symlink() or not source.path.is_file():
            continue
        path = source.path.relative_to(DEFAULT_ROOT).as_posix()
        relative = source.path.relative_to(DEFAULT_ROOT / SCENARIOS[SCENARIO]).as_posix()
        raw = source.path.read_bytes()
        digest = sha256(raw).hexdigest()
        parsed = parse_dataset_source(DEFAULT_ROOT, source.path, source.channel, raw)
        paths.append(relative)
        for record in parsed:
            # Use the same identity as the first registration of an import record.
            identity = json.dumps([DATASET_ID, SCENARIO, path, digest, record.locator], separators=(",", ":"))
            records[sha256(identity.encode()).hexdigest()] = [len(paths) - 1, record.locator]
        if source.path.suffix == ".pdf":
            subprocess.run(
                ["pdftoppm", "-scale-to", "1800", "-png", str(source.path), str(pages / source.path.stem)],
                check=True,
            )
    index = {"paths": paths, "records": records}
    (OUT / "document-index.generated.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    build()
