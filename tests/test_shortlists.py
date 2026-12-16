"""Regression guards for named shortlists (#1521). MANUAL §8.9.

The behaviour is tested in tests/js/shortlists-store.test.js; these hold the
source to the rules a behaviour test cannot see.
"""
import re
import warnings
from pathlib import Path

import pytest

pytestmark = pytest.mark.shared

ROOT = Path(__file__).resolve().parent.parent
STORE = ROOT / "assets/js/shortlists-store.js"
SOURCES = [p for d in ("assets/js", "_includes", "_layouts", "food", "cocktails")
           for p in (ROOT / d).rglob("*") if p.suffix in (".js", ".html")]

FOOD_OLD_KEYS = [
    "htf-shortlist-food-v1", "htf-shortlist-glasses-food-v1",
    "htf-shortlist-portions-food-v1", "htf-shortlist-portions-food-v2",
    "htf-shortlist-batches-food-v1", "htf-shortlist-ticked-food-v1",
    "htf-shortlists-food-v1",
]


def test_a_recipe_slug_names_one_recipe():
    """A list finds a moved or published draft by its slug (shortlists-store.js
    `resolve`), so two recipes with one slug would be confused. Two published
    ones fail; one that involves a draft is reported and never blocks a deploy.
    Reads the drafts where present: in CI it checks the published half only."""
    from collections import defaultdict
    from conftest import ALL_DRAFTS, ALL_MAGIC_BAG, ALL_RECIPES

    published = defaultdict(list)
    for recipe in ALL_RECIPES + ALL_MAGIC_BAG:
        published[recipe.slug].append(str(recipe.path.relative_to(ROOT)))
    clashes = {slug: paths for slug, paths in published.items() if len(paths) > 1}
    assert not clashes, f"two published recipes share a slug, so a shortlist cannot tell them apart: {clashes}"

    seen = {slug: list(paths) for slug, paths in published.items()}
    for draft in ALL_DRAFTS:
        seen.setdefault(draft.slug, []).append(str(draft.path.relative_to(ROOT)))
    with_drafts = sorted((slug, paths) for slug, paths in seen.items() if len(paths) > 1)
    for slug, paths in with_drafts:
        warnings.warn(f"slug {slug!r} names more than one recipe, a draft among them; "
                      f"a shortlist takes the published one: {paths}")


def test_the_storage_key_is_named_in_one_place():
    assert SOURCES, "found no source files to scan: the paths above are wrong"
    naming = sorted(str(p.relative_to(ROOT)) for p in SOURCES
                    if "'htf-lists-'" in p.read_text(encoding="utf-8"))
    assert naming == ["assets/js/shortlists-store.js"], (
        "The shortlists key must be built in shortlists-store.js and nowhere "
        f"else, so there is one place to change it; found it in {naming}")


def test_nothing_calls_localstorage_clear():
    offenders = sorted(str(p.relative_to(ROOT)) for p in SOURCES
                       if re.search(r"localStorage\s*\.\s*clear\s*\(", p.read_text(encoding="utf-8")))
    assert not offenders, (
        "localStorage.clear() empties every deckofpandas.github.io site on the "
        f"origin, Is It Rhubarb Yet included: {offenders}")


def test_foods_old_keys_are_removed_by_name_and_no_cocktail_key_is():
    text = STORE.read_text(encoding="utf-8")
    block = re.search(r"var OLD_KEYS = \{(.*?)\};", text, re.S)
    assert block, "shortlists-store.js has no OLD_KEYS map: the old keys are not being removed"
    named = re.findall(r"'([^']+)'", block.group(1))
    missing = [k for k in FOOD_OLD_KEYS if k not in named]
    assert not missing, f"food's old keys must each be removed by name; missing {missing}"
    cocktail = [k for k in named if "cocktail" in k]
    assert not cocktail, f"cocktails' shortlist is still live and must not be removed: {cocktail}"
    assert "removeItem" in text, "the old keys are listed but never removed"


PAGE = ROOT / "food/shortlists.html"
PAGE_JS = ROOT / "assets/js/shortlists-page.js"
PICKER = ROOT / "_includes/shortlist-picker.html"
INDEX = ROOT / "food/index.html"


def test_the_shortlists_page_exists_and_says_what_it_needs_without_javascript():
    text = PAGE.read_text(encoding="utf-8")
    assert "permalink: /food/shortlists/" in text, "food/shortlists.html must be served at /food/shortlists/"
    noscript = re.search(r"<noscript>(.*?)</noscript>", text, re.S)
    assert noscript and "JavaScript" in noscript.group(1) and "browser" in noscript.group(1), (
        "with scripts off the page must say plainly that shortlists live in this "
        "browser and need JavaScript")
    assert re.search(r"<div[^>]*data-shortlists[^>]*\bhidden\b", text), (
        "the page's own markup must ship hidden, so a reader with scripts off "
        "sees the no-JavaScript line and nothing half-built")


def test_a_list_has_a_page_of_its_own_reached_by_links():
    text = PAGE.read_text(encoding="utf-8")
    js = PAGE_JS.read_text(encoding="utf-8")
    assert 'role="tab' not in text + js, (
        "the lists are an overview and a page each, reached by links, not tabs (#1521)")
    assert "V.pageUrl(" in js, "a list's page is the shortlists page at ?list=<id>, built in one place"
    menu = re.search(r"function crumbsHtml\(current, currentId\) \{(.*?)\n  \}", js, re.S)
    assert menu, "shortlists-page.js has no crumbsHtml(): the scan is reading the wrong place"
    assert "<a href=" in menu.group(1) and 'aria-current="page"' in menu.group(1), (
        "the ▾ beside a list's name opens its lists as links, the current one "
        "marked aria-current: navigation, not a form control")
    assert 'role="menu' not in menu.group(1), "a list of links is not an ARIA menu"


def test_a_list_moves_only_while_arranging_and_a_grip_never_scrolls_the_page():
    js = PAGE_JS.read_text(encoding="utf-8")
    line = re.search(r"function lineHtml\(list\) \{(.*?)\n  \}", js, re.S)
    assert line, "shortlists-page.js has no lineHtml(list): the scan is reading the wrong place"
    assert "arranging ? ' data-reorder-item'" in line.group(1), (
        "a line of the overview is only movable while arranging, where a stray "
        "drag cannot reorder the lists by accident (#1521)")
    scss = (ROOT / "_sass/food/_shortlists-page.scss").read_text(encoding="utf-8")
    grip = re.search(r"\n\.reorder-grip \{(.*?)\n\}", scss, re.S)
    assert grip and "touch-action: none" in grip.group(1), (
        "the grip needs touch-action: none, or a finger on it scrolls the page in "
        "iPad Safari instead of dragging the row")


def test_every_input_on_the_page_has_a_label():
    sources = {"food/shortlists.html": PAGE.read_text(encoding="utf-8"),
               "assets/js/shortlists-page.js": PAGE_JS.read_text(encoding="utf-8"),
               "_includes/shortlist-picker.html": PICKER.read_text(encoding="utf-8")}
    unlabelled = []
    for name, text in sources.items():
        labelled = set(re.findall(r"""<label[^>]*\bfor=["']([\w-]+)""", text))
        for tag in re.findall(r"<input\b[^>]*>", text):
            if 'type="checkbox"' in tag or 'type="radio"' in tag or "aria-label" in tag:
                continue
            ident = re.search(r"""\bid=["']([\w-]+)""", tag)
            if not ident or ident.group(1) not in labelled:
                unlabelled.append(f"{name}: {tag[:80]}")
    assert not unlabelled, (
        "every text input needs a <label for> naming it (a tick box or a preview's "
        "choice sits inside its own label; food-shopping-rows.js gives a number box "
        f"aria-label): {unlabelled}")
    assert re.search(r'<label class="shortlists-preview-choice"><input type="radio"', sources[
        "assets/js/shortlists-page.js"]), "a preview's choice must sit inside its label, which names it"
    assert sum(len(re.findall(r"<input\b", t)) for t in sources.values()) >= 3, (
        "found fewer inputs than the page has: the scan above is reading the wrong files")


def test_the_food_index_only_browses():
    text = INDEX.read_text(encoding="utf-8")
    left = [marker for marker in ('id="shortlist-only"', 'id="shopping-list"', "data-shared-shortlist",
                                  "data-shortlist-export-panel", "recipe-data.html", "shortlist-export.js")
            if marker in text]
    assert not left, (
        "the food index is for browsing; its lists, their shopping and sharing "
        f"live on food/shortlists.html (#1521). Back on the index: {left}")
    assert re.search(r'<a class="shortlists-link" href="\{\{ \'/food/shortlists/\' \| relative_url \}\}" '
                     r'data-shortlists-link>', text), (
        "the index must link to the shortlists page, as a link that counts lists")


def test_a_lists_number_is_set_after_everything_that_redraws_the_scaler():
    layout = (ROOT / "_layouts/recipe.html").read_text(encoding="utf-8")
    order = ["recipe-scale.js", "ingredient-units.js", "recipe-lists.js"]
    found = [layout.find("/assets/js/" + name) for name in order]
    assert -1 not in found, f"_layouts/recipe.html no longer loads all of {order}"
    assert found == sorted(found), (
        "recipe-lists.js must load after recipe-scale.js, whose hook it uses, and "
        "after ingredient-units.js, which redraws the amounts: loaded earlier, a "
        "list's number is set and then drawn over with the recipe's own (#1521)")


FOOD_BUTTONS = ["food/index.html", "_includes/food/recipe-row.html", "_includes/page-actions.html"]


@pytest.mark.parametrize("source", FOOD_BUTTONS)
def test_every_food_shortlist_button_says_what_it_is_and_where_it_starts(source):
    text = (ROOT / source).read_text(encoding="utf-8")
    if source.endswith("page-actions.html"):
        text = text.split('{% if page.site_key == "food" %}')[1].split("{% else %}")[0]
    buttons = re.findall(r'<button[^>]*class="btn-shortlist"[^>]*>', text, re.S)
    assert buttons, f"{source} has no shortlist button: the scan is reading the wrong place"
    for button in buttons:
        for attribute in ("data-shortlist-key=", "data-shortlist-title=", "data-portions=", "hidden"):
            assert attribute in button, (
                f"{source}'s shortlist button has no {attribute}: the picker needs the "
                "recipe's key, its name and the portions it starts at, and the button "
                "ships hidden until the script that works it has run")
