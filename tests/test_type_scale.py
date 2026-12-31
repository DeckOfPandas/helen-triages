"""The type scale, held as a ratchet: a font size is a step from
`_sass/shared/_tokens.scss`, never a rem figure of its own (DECISIONS §13.10).

Read in every stylesheet but the tokens file: a `font-size` with a rem figure
in it, a `$size:` argument with one, and a variable whose name ends in `size`
set to one. An em or a percentage is not read, because it is a size relative
to its parent and not a step.

`KNOWN` is the sizes that are deliberately not steps, as a count per file,
each with its reason. A count never rises, and a file not named has none.
When one of them joins the scale, lower its count in the same commit.
"""
import re
from pathlib import Path

import pytest

pytestmark = pytest.mark.shared

ROOT = Path(__file__).resolve().parent.parent
TOKENS = "_sass/shared/_tokens.scss"
REM = r"(?<![\w.$-])\d*\.?\d+rem\b"
OFF_SCALE = (
    re.compile(r"font-size\s*:[^;{}]*?" + REM),
    re.compile(r"\$size\s*:\s*" + REM),
    re.compile(r"^\s*\$[\w-]*size(?:-[\w-]+)?\s*:\s*" + REM),
)

KNOWN = {
    # The letter inside the (i) ring, drawn to fit a ring smaller than any step.
    "_sass/cocktails/_ship-key.scss": 1,
    "_sass/food/_ingredient-hints.scss": 1,
    # The section heading: its nearest step is the narrow-phone title's, and
    # size is all that keeps a title above it. Helen's to choose.
    "_sass/food/_recipe-header.scss": 1,
    # The back arrow is a drawing sized by its font-size, at Helen's number.
    "_sass/shared/_chrome.scss": 1,
    # The wordmark's two sizes: lettering, fitted to the header by its own sums.
    "_sass/shared/_layout.scss": 2,
    # The 404's numeral, which scales with the window.
    "_sass/shared/_not-found.scss": 1,
}


def _stylesheets():
    found = sorted(list((ROOT / "_sass").rglob("*.scss")) + list((ROOT / "assets" / "css").glob("*.scss")))
    return [p for p in found if p.relative_to(ROOT).as_posix() != TOKENS]


def _off_scale(path):
    """(line number, line) for each rem font size a stylesheet writes out."""
    out = []
    for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        code = line.split("//")[0]
        if any(rx.search(code) for rx in OFF_SCALE):
            out.append((n, line.strip()))
    return out


def test_the_scan_reads_the_stylesheets():
    """An empty scan would pass every test below."""
    sheets = _stylesheets()
    assert len(sheets) > 10, f"only {len(sheets)} stylesheets found under _sass/ and assets/css/"
    tokens = (ROOT / TOKENS).read_text(encoding="utf-8")
    steps = re.findall(r"^\$(?:text|head)-\w+:\s*([\d.]+)rem;", tokens, re.M)
    assert steps and steps == sorted(steps, key=float), (
        f"the steps in {TOKENS} are not in ascending order: {steps}")
    assert len(set(steps)) == len(steps), f"two steps in {TOKENS} share a size: {steps}"


def test_the_scan_catches_each_way_of_writing_a_size(tmp_path):
    sheet = tmp_path / "x.scss"
    sheet.write_text(
        ".a { font-size: 0.83rem; }\n"
        ".b { @include index-section-label($size: 1.4rem); }\n"
        "$row-title-size: 1.2rem;\n"
        ".c { font-size: $text-sm; padding: 0.83rem; }\n"
        ".d { font-size: 0.9em; }  // font-size: 2rem\n",
        encoding="utf-8")
    assert [n for n, _ in _off_scale(sheet)] == [1, 2, 3]


def test_no_stylesheet_gains_a_font_size_outside_the_scale():
    problems = []
    for path in _stylesheets():
        rel = path.relative_to(ROOT).as_posix()
        found, allowed = _off_scale(path), KNOWN.get(rel, 0)
        if len(found) > allowed:
            listed = "\n".join(f"      {rel}:{n}: {line}" for n, line in found)
            problems.append(f"  {rel} writes {len(found)} rem font sizes, and {allowed} are known:\n{listed}")
    assert not problems, (
        "A font size is a step of the type scale ($text-xxs to $head-xl in "
        f"{TOKENS}), not a rem figure:\n" + "\n".join(problems))


def test_known_counts_fall_when_a_stylesheet_is_folded_in():
    stale = []
    for rel, allowed in sorted(KNOWN.items()):
        path = ROOT / rel
        actual = len(_off_scale(path)) if path.is_file() else 0
        if actual < allowed:
            stale.append(f"  {rel}: KNOWN says {allowed}, the file has {actual}")
    assert not stale, (
        "KNOWN in tests/test_type_scale.py is higher than the stylesheets "
        "need, which leaves room for a new size:\n" + "\n".join(stale))
