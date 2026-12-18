"""scripts/unzip_inbox.py extracts only from tmp/inbox/, only into a new folder under tmp/."""
import importlib.util
import os
import zipfile

import pytest

pytestmark = pytest.mark.shared

_SPEC = importlib.util.spec_from_file_location(
    "unzip_inbox", os.path.join(os.path.dirname(__file__), "..", "scripts", "unzip_inbox.py"))
unzip_inbox = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(unzip_inbox)


@pytest.fixture
def root(tmp_path, monkeypatch):
    (tmp_path / "tmp" / "inbox").mkdir(parents=True)
    monkeypatch.setattr(unzip_inbox, "ROOT", str(tmp_path))
    return tmp_path


def _zip(path, members):
    with zipfile.ZipFile(path, "w") as z:
        for name in members:
            z.writestr(name, "x")
    return str(path)


def test_extracts_into_a_new_folder(root):
    src = _zip(root / "tmp" / "inbox" / "a.zip", ["one.jpg", "sub/two.jpg"])
    out = str(root / "tmp" / "batch")
    assert unzip_inbox.extract(src, out) == ["one.jpg", "sub/two.jpg"]
    assert (root / "tmp" / "batch" / "sub" / "two.jpg").exists()


def test_refuses_a_member_that_escapes(root):
    src = _zip(root / "tmp" / "inbox" / "a.zip", ["../../escape.txt"])
    out = str(root / "tmp" / "batch")
    with pytest.raises(SystemExit, match="escapes"):
        unzip_inbox.extract(src, out)
    assert not (root / "escape.txt").exists()
    assert not os.path.exists(out)


@pytest.mark.parametrize("zip_where, out_where, why", [
    ("tmp/a.zip", "tmp/batch", "not in tmp/inbox"),
    ("tmp/inbox/a.zip", "batch", "not in tmp/"),
    ("tmp/inbox/a.zip", "tmp/inbox", "already exists"),
])
def test_refuses_paths_outside_its_folders(root, zip_where, out_where, why):
    src = _zip(root / zip_where, ["one.jpg"])
    with pytest.raises(SystemExit, match=why):
        unzip_inbox.extract(src, str(root / out_where))
