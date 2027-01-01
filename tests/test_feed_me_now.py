"""The "feed me now" button: mains on the table in 45 minutes. On trial.

`_plugins/feed_me_now.rb` is the whole feature. Its reading of a time is plain
Ruby, so one subprocess runs the real thing here with no build.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

pytestmark = pytest.mark.food

ROOT = Path(__file__).resolve().parent.parent
TAG = "feed me now"

MINUTES = {
    "None": 0, "2 mins": 2, "About 4 mins": 4, "10–30 mins": 30, "1 hr": 60,
    "1 hr 30 mins": 90, "2½–3¼ hrs": 195, "1 hr 10 mins – 1 hr 30 mins": 90,
    "10 mins, plus 30 mins marinating": 40, "30 mins soaking the morels": 30,
    "1¾–2½ hrs poaching, then 20–30 mins roasting": 180,
    # Cooling is not counted, with or without a length.
    "25 mins, plus cooling": 25, "20 mins, plus overnight cooling": 20,
    "20 mins plus 1 hr cooling": 20,
    # A wait with no length, or a time nobody has settled, is no reading.
    "20 mins plus marinating": None, "10 mins plus overnight marinating": None,
    "45 mins, plus brining and drying": None, "Until done": None, "QQ": None,
    "Estimated 20 mins": None, "QQ 20 mins": None, "": None, None: None,
    "20": None, "2 days": None,
}

RECIPES = [
    ({"tags": ["main"], "prep_time": "20 mins", "cook_time": "25 mins"}, True),
    ({"tags": ["main"], "prep_time": "20 mins", "cook_time": "26 mins"}, False),
    ({"tags": ["side"], "prep_time": "5 mins", "cook_time": "5 mins"}, False),
    ({"tags": ["main"], "prep_time": "5 mins", "cook_time": "5 mins",
      "start": "the day before"}, False),
    ({"tags": ["main"], "prep_time": "5 mins"}, False),
]


def _ruby(program, value):
    ruby = shutil.which("ruby")
    assert ruby, "Ruby is not on PATH, and it builds the site."
    run = subprocess.run(
        [ruby, "-rjson", "-r", str(ROOT / "_plugins" / "feed_me_now.rb"), "-e", program],
        input=json.dumps(value), capture_output=True, text=True, encoding="utf-8")
    assert run.returncode == 0, run.stderr
    return json.loads(run.stdout)


def test_a_time_reads_as_its_longest_or_not_at_all():
    texts = list(MINUTES)
    got = _ruby("puts JSON.parse(STDIN.read).map { |t| FeedMeNow.minutes(t) }.to_json", texts)
    wrong = {t: (g, MINUTES[t]) for t, g in zip(texts, got) if g != MINUTES[t]}
    assert not wrong, f"{{time: (read as, should be)}}: {wrong}"


def test_only_a_quick_main_with_no_start_qualifies():
    got = _ruby("puts JSON.parse(STDIN.read).map { |d| FeedMeNow.quick?(d, 'x') }.to_json",
                [data for data, _ in RECIPES])
    assert got == [want for _, want in RECIPES]


def test_no_recipe_or_taxonomy_writes_the_tag():
    """It is worked out at build, so dropping the trial touches no recipe."""
    files = sorted((ROOT / "_food_recipes").glob("*.md"))
    assert files, "No recipes were read, so this checked nothing."
    tags = {f.name: yaml.safe_load(f.read_text(encoding="utf-8").split("---", 2)[1])["tags"]
            for f in files}
    written = [name for name, its in tags.items() if TAG in its]
    assert not written, f"`{TAG}` is written in {written}; take it out."
    assert TAG not in (ROOT / "_data" / "food" / "taxonomy.yml").read_text(encoding="utf-8")


def test_every_exception_is_a_recipe():
    for slug in _ruby("puts FeedMeNow::ALSO.to_json", None):
        assert (ROOT / "_food_recipes" / f"{slug}.md").exists(), f"ALSO names no recipe: {slug}"


def test_the_live_index_has_the_button_and_marks_rows(prod_site):
    html = (prod_site / "food" / "index.html").read_text(encoding="utf-8")
    assert f'data-tag="{TAG}"' in html, "The index draws no button."
    marked = [tags.split(",") for tags in re.findall(r'data-tags="([^"]*)"', html)
              if TAG in tags.split(",")]
    assert marked and all("main" in tags for tags in marked), marked
