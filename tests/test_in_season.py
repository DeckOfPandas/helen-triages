"""IN SEASON on the food index, and the fish note on a recipe page.

`_plugins/in_season.rb` is plain Ruby, so one subprocess runs the real thing
over the published recipes with no build. SOURCE also carries the leads and the
counts Is It Rhubarb Yet? expects, as read at one commit: a recipe added since
is not in them, so only the recipes they name are compared. MANUAL §7.1.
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
SOURCE = json.loads((ROOT / "_data/food/season_draft.json").read_text(encoding="utf-8"))
RATINGS = yaml.safe_load((ROOT / "_data/food/fish_ratings.yml").read_text(encoding="utf-8"))
WEEKS = '"weeks"'


def _front_matter(path: Path) -> dict:
    return yaml.safe_load(path.read_text(encoding="utf-8").split("\n---", 1)[0])


@pytest.fixture(scope="module")
def recipes() -> dict:
    found = {p.stem: _front_matter(p) for p in sorted((ROOT / "_food_recipes").glob("*.md"))}
    assert len(found) > 100
    return found


@pytest.fixture(scope="module")
def rows(recipes) -> dict:
    ruby = shutil.which("ruby")
    assert ruby, "Ruby is not on PATH, and it builds the site."
    program = ('input = JSON.parse(STDIN.read); names = InSeason.title_names(input["source"]); '
               'puts input["recipes"].transform_values { |r| InSeason.row(r, input["source"], names) }.to_json')
    wanted = {slug: {"title": fm["title"], "main_ingredients": fm["main_ingredients"]}
              for slug, fm in recipes.items()}
    run = subprocess.run(
        [ruby, "-rjson", "-r", str(ROOT / "_plugins" / "in_season.rb"), "-e", program],
        input=json.dumps({"source": SOURCE, "recipes": wanted}),
        capture_output=True, text=True, encoding="utf-8")
    assert run.returncode == 0, run.stderr
    return json.loads(run.stdout)


def _shown(leads, month, all_year):
    return any(SOURCE["foods"].get(f, {}).get("months", "." * 12)[month] in "FS"
               or (all_year and f in SOURCE["allYear"]) for f in leads)


def test_the_leading_foods_are_the_ones_expected(rows):
    wrong = {}
    for slug, leads in SOURCE["leads"].items():
        want = [] if slug in SOURCE["avoidLed"] else leads
        got = rows[slug]["leads"] if slug in rows else "no such recipe"
        if got != want:
            wrong[slug] = {"want": want, "got": got}
    assert not wrong, wrong


@pytest.mark.parametrize("switch, all_year", [("seasonalOnly", False), ("withAllYear", True)])
def test_each_month_shows_as_many_recipes_as_expected(rows, switch, all_year):
    named = [rows[slug]["leads"] for slug in SOURCE["leads"]]
    got = [sum(_shown(leads, m, all_year) for leads in named) for m in range(12)]
    assert got == SOURCE["counts"][switch]


def test_a_recipe_led_by_a_fish_to_avoid_never_shows(rows):
    assert SOURCE["avoidLed"]
    for slug in SOURCE["avoidLed"]:
        assert rows[slug]["leads"] == [], slug


def test_every_recipe_shown_has_a_heart(rows):
    """A seasonal lead is a main ingredient, so its row has a word to mark."""
    bare = [slug for slug, row in rows.items()
            for food in row["leads"]
            if food in SOURCE["foods"] and food not in row["foods"].values()]
    assert not bare, bare


def test_the_index_has_the_months_and_not_the_weeks(prod_site):
    html = (prod_site / "food/index.html").read_text(encoding="utf-8")
    assert re.findall(r'data-month="(\w+)"', html) == (
        "jan feb mar apr may jun jul aug sep oct nov dec".split())
    assert WEEKS not in html
    weeks = json.loads((prod_site / "food/season.json").read_text(encoding="utf-8"))
    assert set(weeks) == set(SOURCE["foods"])
    assert all(len(its) == 52 for its in weeks.values())


def test_a_recipe_page_says_nothing_about_seasons(prod_site):
    pages = sorted((prod_site / "food/recipes").glob("*/index.html"))
    assert pages
    marked = [p.parent.name for p in pages
              if re.search(r"season-heart|data-food=|data-season=", p.read_text(encoding="utf-8"))]
    assert not marked, marked


def _fish_in(fm) -> set:
    lines = [str(item["item"]).lower() for group in fm["ingredient_groups"]
             for item in group["items"] if isinstance(item, dict) and item.get("item")]
    return {fish for fish in RATINGS if any(fish in line for line in lines)}


def test_a_rated_fish_has_its_mark_and_its_note(site, recipes):
    fishy = {slug: _fish_in(fm) for slug, fm in recipes.items() if _fish_in(fm)}
    assert fishy
    for slug, fish in fishy.items():
        html = (site / f"food/recipes/{slug}/index.html").read_text(encoding="utf-8")
        assert html.count('class="fish-mark" href="#fish-note"') >= len(fish), slug
        assert html.count('id="fish-note"') == 1, slug
        for name in fish:
            its = RATINGS[name]
            assert f"is rated {its['rated']} ({its['by']}, {its['as_of']})" in html, slug
        assert (recipes[slug].get("fish_swap") or "More on") in html, slug


def test_a_swap_is_only_written_where_a_note_shows_it(recipes):
    lost = [slug for slug, fm in recipes.items() if fm.get("fish_swap") and not _fish_in(fm)]
    assert not lost, lost
