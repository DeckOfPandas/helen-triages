"""Regression guards for food's named shortlists and its menu (#1603).
MANUAL §8.9.

The behaviour is tested in tests/js/shortlists-store.test.js, -view and
-share; these hold the source to the rules a behaviour test cannot see.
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
    "htf-shortlists-food-v1", "htf-lists-food-v1",
]


def test_a_recipe_slug_names_one_recipe():
    """A list knows a recipe by its slug (shortlists-store.js `slugOf`), so a
    draft that is published stays on its lists, and two recipes with one slug
    would be confused. Two published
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
    assert re.search(r"var OLD_KEYS = \{\s*food: \[", text), (
        "shortlists-store.js has no OLD_KEYS map for food: the old keys are not being removed")
    literal = set(re.findall(r"'(htf-[a-z0-9-]+-v\d+)'", text))
    missing = [k for k in FOOD_OLD_KEYS if k not in literal]
    assert not missing, f"food's old keys must each be named, to be read once and removed; missing {missing}"
    strangers = sorted(k for k in literal if k not in FOOD_OLD_KEYS)
    assert not strangers, (
        "shortlists-store.js names a key that is neither its own (built from the "
        f"site) nor one of food's old ones, so it would be removed unasked: {strangers}")
    assert "cocktail" not in " ".join(literal), "cocktails' shortlist is live and must not be removed"
    assert "removeItem" in text, "the old keys are listed but never removed"
    migrate = re.search(r"function migrate\(\) \{(.*?)\n  \}", text, re.S)
    assert migrate and migrate.group(1).index("write(KEY") < migrate.group(1).index("removeOld()"), (
        "the old keys must be removed only after the new key is written: a list "
        "deleted before it is saved elsewhere cannot be recovered (#1603)")


PAGE = ROOT / "food/shortlists.html"
PAGE_JS = ROOT / "assets/js/shortlists-page.js"
MENU = ROOT / "food/menu.html"
MENU_JS = ROOT / "assets/js/menu-page.js"
PICKER = ROOT / "_includes/shortlist-picker.html"
PICKER_JS = ROOT / "assets/js/shortlist-picker.js"
INDEX = ROOT / "food/index.html"
FEATURE = [PAGE, PAGE_JS, MENU, MENU_JS, PICKER, PICKER_JS,
           ROOT / "assets/js/shortlists-view.js", STORE, ROOT / "assets/js/shortlists-shop.js",
           ROOT / "assets/js/shortlists-share.js"]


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


def test_the_lists_the_open_list_the_menu_and_its_shopping_are_one_page():
    assert not (ROOT / "food/shortlists-shopping.html").exists(), (
        "the shopping list is a view of the shortlists page, opened from the menu "
        "card: it should have no page of its own (#1603)")
    text = PAGE.read_text(encoding="utf-8")
    for part in ("data-shortlists-rail", "data-shortlists-main", "data-shortlists-side"):
        assert part in text, f"food/shortlists.html should hold the lists, the open list and the menu card; no {part}"
    js = PAGE_JS.read_text(encoding="utf-8")
    assert 'role="tab' not in text + js, "the lists on the left are a list of buttons, not ARIA tabs"
    assert not re.search(r"[?&]list=", js), (
        "the open list is this browser's to remember, not an address: a list has no page of its own")


def test_a_grip_never_scrolls_the_page_and_moves_by_keyboard_too():
    scss = (ROOT / "_sass/food/_shortlists-page.scss").read_text(encoding="utf-8")
    grip = re.search(r"\n\.reorder-grip \{(.*?)\n\}", scss, re.S)
    assert grip and "touch-action: none" in grip.group(1), (
        "the grip needs touch-action: none, or a finger on it scrolls the page in "
        "iPad Safari instead of dragging the row")
    js = PAGE_JS.read_text(encoding="utf-8")
    assert "ArrowUp" in js and "ArrowDown" in js, (
        "a row must also move with the arrow keys on its grip: dragging alone leaves a keyboard out")
    assert "HTF.dragReorder.attach" in js and "dropOn:" in js, (
        "lists and recipes reorder by dragging (pointer events, in drag-reorder.js), "
        "and a recipe can be let go on a list on the left")


def test_every_input_on_the_page_has_a_label():
    sources = {str(p.relative_to(ROOT)): p.read_text(encoding="utf-8") for p in (PAGE, PAGE_JS, PICKER, MENU)}
    unlabelled = []
    for name, text in sources.items():
        labelled = set(re.findall(r"""<label[^>]*\bfor=["']([\w-]+)""", text))
        for tag in re.findall(r"<(?:input|textarea)\b[^>]*>", text):
            if 'type="checkbox"' in tag or "aria-label" in tag:
                continue
            ident = re.search(r"""\bid=["']([\w-]+)""", tag)
            if not ident or ident.group(1) not in labelled:
                unlabelled.append(f"{name}: {tag[:80]}")
    assert not unlabelled, (
        "every box that is typed in needs a <label for> naming it (a tick box sits "
        f"inside its own label, or carries aria-label): {unlabelled}")
    assert sum(len(re.findall(r"<(?:input|textarea)\b", t)) for t in sources.values()) >= 5, (
        "found fewer inputs than the page has: the scan above is reading the wrong files")


def test_the_food_index_only_browses():
    text = INDEX.read_text(encoding="utf-8")
    left = [marker for marker in ('id="shortlist-only"', 'id="shopping-list"', "data-shared-shortlist",
                                  "data-shortlist-export-panel", "recipe-data.html", "shortlist-export.js",
                                  "data-shortlists-link")
            if marker in text]
    assert not left, (
        "the food index is for browsing: no shortlisted view, no shopping list and "
        f"no link of its own, since the header carries SHORTLISTS (n) (#1603). Back on the index: {left}")


def test_a_recipe_page_behaves_the_same_however_it_was_reached():
    layout = (ROOT / "_layouts/recipe.html").read_text(encoding="utf-8")
    left = [marker for marker in ("recipe-lists.js", "data-shortlists-back", "data-recipe-lists") if marker in layout]
    assert not left, (
        "a recipe page opened from a list is the recipe page: no way back to one "
        f"list, no list's number in the scaler, no cook box beside it (#1603). Still there: {left}")
    assert not (ROOT / "assets/js/recipe-lists.js").exists(), "recipe-lists.js is retired with the page per list"
    actions = (ROOT / "_includes/page-actions.html").read_text(encoding="utf-8")
    food = actions.split('{% if page.site_key == "food" %}')[1].split("{% else %}")[0]
    assert re.search(r'<a class="btn-see-shortlist"[^>]*data-see-shortlists[^>]*hidden', food, re.S), (
        '"see shortlists (n)" sits beside the pill on a food recipe page, hidden until there is a list')


def test_the_header_link_is_foods_and_absent_until_there_is_a_list():
    layout = (ROOT / "_layouts/default.html").read_text(encoding="utf-8")
    header = re.search(r"<header class=\"site-header\">(.*?)</header>", layout, re.S)
    assert header, "found no <header> in _layouts/default.html: the scan is reading the wrong place"
    assert "shortlist" not in header.group(1).lower(), (
        "the header is one template for both sites (#374): SHORTLISTS (n) is put "
        "in it by food's own script, never written into the shared markup")
    assert re.search(r'\{% if page.site_key == "food" %\}\s*\{% include shortlist-picker.html %\}', layout), (
        "the header link's template must be included on food pages only")
    js = PICKER_JS.read_text(encoding="utf-8")
    assert "headerLink.hidden = !count" in js, "the header link must be hidden while there are no lists"
    assert ".site-header:not(.site-neutral)" in js, (
        "a page that belongs to neither site (about) shows both doors and must not carry food's link")


def test_the_menu_page_reads_its_link_and_saves_nothing():
    js = MENU_JS.read_text(encoding="utf-8")
    assert "localStorage" not in js and not re.search(r"HTF\.lists\b(?!Share)", js), (
        "opening a shared menu saves nothing: menu-page.js must not touch the lists or their storage")
    text = MENU.read_text(encoding="utf-8")
    assert "permalink: /food/menu/" in text, "food/menu.html must be served at /food/menu/"
    assert "recipe-data.html" not in text and "shopping" not in text.split("<article")[1].split("</article>")[0], (
        "a shared menu is dishes and names only: no ingredients blob and no shopping list")


def test_costs_show_only_where_the_build_has_them_and_only_when_switched_on():
    js = PAGE_JS.read_text(encoding="utf-8")
    button = re.search(r"function costsButton\(\) \{(.*?)\n  \}", js, re.S)
    assert button and "if (!site.hasCosts) return '';" in button.group(1), (
        '"show costs" must be absent where the build carries no costs (site.show_costs)')
    on = re.search(r"function costsOn\(\) \{(.*?)\n  \}", js, re.S)
    assert on and "site.hasCosts && lists.aside.costs()" in on.group(1), (
        "a figure shows only where costs exist and the switch, off by default, is on")


def test_nothing_the_feature_says_uses_the_second_person():
    offenders = []
    for path in FEATURE:
        for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if re.search(r"\b(you|your|yours)\b", line, re.I):
                offenders.append(f"{path.relative_to(ROOT)}:{n}: {line.strip()[:90]}")
    assert not offenders, f"no second person in the shortlists feature, comments included (#1603): {offenders}"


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
