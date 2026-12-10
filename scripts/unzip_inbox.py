#!/usr/bin/env python3
"""Extract a zip from tmp/inbox/ into a new, empty folder under tmp/.

    python3 scripts/unzip_inbox.py "tmp/inbox/<name>.zip" tmp/<folder>

The container has no `unzip`, and this is safer than one: it refuses a zip
outside tmp/inbox/, a target outside tmp/ or one that already exists, and
any member whose path would land outside the target. It lists every member
before extracting. MANUAL §9.2.1.
"""
from __future__ import annotations

import os
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _inside(path: str, folder: str) -> bool:
    return os.path.realpath(path).startswith(os.path.realpath(folder) + os.sep)


def extract(zip_path: str, out: str) -> list[str]:
    """Extract `zip_path` into the new folder `out`; return the member names."""
    if not _inside(zip_path, os.path.join(ROOT, "tmp", "inbox")):
        raise SystemExit(f"refused -- {zip_path} is not in tmp/inbox/")
    if not _inside(out, os.path.join(ROOT, "tmp")):
        raise SystemExit(f"refused -- {out} is not in tmp/")
    if os.path.exists(out):
        raise SystemExit(f"refused -- {out} already exists")
    with zipfile.ZipFile(zip_path) as z:
        members = z.infolist()
        for info in members:
            if not _inside(os.path.join(out, info.filename), out):
                raise SystemExit(f"refused -- member {info.filename} escapes {out}")
        os.makedirs(out)
        z.extractall(out)
    return [info.filename for info in members]


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(__doc__.strip().splitlines()[2], file=sys.stderr)
        return 2
    for name in extract(argv[0], argv[1]):
        print(name)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
