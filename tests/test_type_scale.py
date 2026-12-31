"""The type scale, held as a ratchet: a font size is a step from
`_sass/shared/_tokens.scss`, never a rem figure of its own (DECISIONS §13.10).

Read in every stylesheet but the tokens file: a `font-size` with a rem figure
in it, a `$size:` argument with one, and a variable whose name ends in `size`
set to one. An em or a percentage is not read, because it is a size relative
to its parent and not a step.

`KNOWN` is what predates the scale, as a count per file. A count never rises,
and a file not named has none. When a page type is folded into the scale its
count falls: lower it here in the same commit, and delete the line at zero.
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
    # The title's two sizes: scripts/title_phone_lines.py reads the phone one
    # as a figure, so they move with that script.
    "_sass/cocktails/_cocktail.scss": 2,
    # Not folded into the scale yet (#1638).
    "_sass/cocktails/_cards.scss": 6,
    "_sass/cocktails/_filters.scss": 11,
    "_sass/cocktails/_reference.scss": 10,
    "_sass/cocktails/_ship-key.scss": 7,
    "_sass/cocktails/_shortlist.scss": 13,
    "_sass/cocktails/_universe.scss": 3,
    "_sass/food/_about.scss": 2,
    "_sass/food/_active-filter-states.scss": 1,
    "_sass/food/_badges.scss": 1,
    "_sass/food/_category-labels.scss": 4,
    "_sass/food/_ingredient-hints.scss": 7,
    "_sass/food/_ingredient-switches.scss": 1,
    "_sass/food/_recipe-annotations.scss": 2,
    "_sass/food/_recipe-header.scss": 7,
    "_sass/food/_recipe-ingredients-method.scss": 3,
    "_sass/food/_recipe-list.scss": 5,
    "_sass/food/_recipe-notes-body.scss": 7,
    "_sass/food/_recipe-scale.scss": 2,
    "_sass/food/_search.scss": 1,
    "_sass/food/_shopping-list.scss": 12,
    "_sass/food/_shortlist-picker.scss": 3,
    "_sass/food/_shortlist.scss": 2,
    "_sass/food/_shortlists-page.scss": 15,
    "_sass/food/_temperature-chart.scss": 15,
    "_sass/food/_timings.scss": 13,
    "_sass/shared/_chrome.scss": 1,
    "_sass/shared/_furniture.scss": 4,
    "_sass/shared/_layout.scss": 6,
    "_sass/shared/_not-found.scss": 3,
    "_sass/shared/_results-bar.scss": 2,
    "_sass/shared/_rule.scss": 4,
    "_sass/shared/_shortlist-export.scss": 5,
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
