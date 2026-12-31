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


def test_the_backup_box_holds_the_lists_and_its_buttons_say_what_they_do():
    """#1675: the three buttons' words are Helen's, one to a line."""
    text = PAGE.read_text(encoding="utf-8")
    words = {"data-backup-copy": "Copy the data for these lists",
             "data-backup-add": "Import this data to these lists without deleting anything",
             "data-backup-replace": "Replace these lists with this data"}
    for hook, said in words.items():
        button = re.search(r"<li><button[^>]*\b%s>(.*?)</button></li>" % hook, text, re.S)
        assert button, f"food/shortlists.html must hold the {hook} button in a list item of its own: one to a line"
        assert re.sub(r"\{%.*?%\}", "", button.group(1)).strip() == said, (
            f"the {hook} button must read {said!r}; it reads {button.group(1).strip()!r}")
    assert "icons/copy.svg" in re.search(r"<button[^>]*data-backup-copy>(.*?)</button>", text, re.S).group(1), (
        "the copy button wears the copy icon (_includes/icons/copy.svg)")
    js = PAGE_JS.read_text(encoding="utf-8")
    assert "backup.addEventListener('toggle', showData)" in js, (
        "opening the section must put the lists' data in the box (showData on the details' toggle)")
    shows = re.search(r"function showData\(\) \{(.*?)\n  \}", js, re.S)
    assert shows and "box.value !== shown" in shows.group(1), (
        "showData must leave the box alone once something else is pasted over what the page put there")


def test_the_open_list_goes_as_one_link_from_beside_its_name():
    """#1674. The link's shape is tests/js/shortlists-share.test.js's."""
    js = PAGE_JS.read_text(encoding="utf-8")
    head = re.search(r"function headHtml\(list\) \{(.*?)\n  \}", js, re.S)
    assert head and 'class="shortlists-share" data-act="share"' in head.group(1) and "aria-label" in head.group(1), (
        "the open list's head must draw the share button beside its name, named for a screen reader")
    assert js.count("HTF.listsShare.listLink(pageUrl, list)") == 2, (
        "the link copied and the link shown in the box are both listLink() of the open list")
    assert 'template data-icon="share"' in PAGE.read_text(encoding="utf-8"), (
        "food/shortlists.html must carry the share icon in a <template> for the script to draw")


def test_the_open_lists_name_renames_it_and_deleting_sits_under_its_rows():
    """#1673, Helen's pick of the candidates. DECISIONS §8.3."""
    js = PAGE_JS.read_text(encoding="utf-8")
    title = re.search(r"function titleHtml\(.*?\n  \}", js, re.S).group(0)
    assert 'class="shortlists-title-name" data-act="rename"' in title, (
        "the open list's name is the button that renames it (titleHtml's `rename`)")
    head = re.search(r"function headHtml\(list\) \{(.*?)\n  \}", js, re.S).group(1)
    assert "act('rename'" not in head and "act('delete'" not in head, (
        "the head holds no rename or delete link: the name renames, and deleting is under the rows")
    assert "shortlists-count-row" in head and head.index("V.countText") < head.index("act('move'"), (
        "\"move recipes\" sits at the right of the count line, in one row with it")
    foot = re.search(r"function footHtml\(list\) \{(.*?)\n  \}", js, re.S)
    assert foot and "act('delete', {}, 'delete this list')" in foot.group(1) and "V.deleteQuestion" in foot.group(1), (
        "\"delete this list\" and the question it asks sit under the open list's rows (footHtml)")


def test_the_lists_on_the_left_have_two_headings_and_boxes_with_no_word():
    """#1673: LIST over the names, MENU over the boxes."""
    js = PAGE_JS.read_text(encoding="utf-8")
    rail = re.search(r"function railHtml\(\) \{(.*?)\n  \}", js, re.S).group(1)
    assert "<span>list</span><span>menu</span>" in rail, (
        "the rail is headed \"list\" over the names and \"menu\" over the boxes")
    assert "tickBox(''," in rail and "'put ' + name + ' on the menu'" in rail, (
        "a list's menu box has no word under it, the heading says it once, and it keeps its spoken label")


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
        f"no link of its own, since the header carries one (#1603). Back on the index: {left}")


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
        "the header is one template for both sites (#374): the link to the shortlists "
        "is put in it by food's own script, never written into the shared markup")
    assert re.search(r'\{% if page.site_key == "food" %\}\s*\{% include shortlist-picker.html %\}', layout), (
        "the header link's template must be included on food pages only")
    js = PICKER_JS.read_text(encoding="utf-8")
    assert "headerLink.hidden = !count" in js, "the header link must be hidden while there are no lists"
    assert "headerLink.setAttribute('aria-label', V.headerLabel(count))" in js, (
        "the header link shows a tick and a number, so its name must be said in full: aria-label from V.headerLabel")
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


FOOD_BUTTONS = ["_includes/food/recipe-row.html", "_includes/page-actions.html"]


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


@pytest.mark.parametrize("page, include", [
    ("food/index.html", "food/recipe-row.html"),
    ("_layouts/recipe.html", "food/recipe-row.html"),
    ("cocktails/index.html", "cocktails/drink-card.html"),
    ("_layouts/cocktail.html", "cocktails/drink-card.html"),
])
def test_a_row_and_a_card_are_written_once(page, include):
    """A second copy of the markup drifts from the first in silence (#1639)."""
    text = (ROOT / page).read_text(encoding="utf-8")
    assert "{% include " + include in text, f"{page} no longer draws {include}"
    for own in ('class="recipe-row-content"', 'class="drink-card-body"'):
        assert own not in text, f"{page} writes its own {own}: it belongs in {include}"


# --- the look: the site's own components and tokens (#1603) ------------------

STYLES = [ROOT / "_sass/food/_shortlists-page.scss", ROOT / "_sass/food/_shortlist-picker.scss"]


def _declarations(path):
    """(line number, property, value) for each declaration, comments dropped."""
    for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        match = re.match(r"\s*([a-z-]+):\s*([^;{]+);", re.sub(r"//.*", "", line))
        if match:
            yield n, match.group(1), match.group(2).strip()


def test_the_shortlists_page_has_one_title_and_it_is_a_recipes():
    js = PAGE_JS.read_text(encoding="utf-8")
    assert js.count("<h1") == 1, (
        f"shortlists-page.js writes <h1 in {js.count('<h1')} places: every view's title "
        "comes from titleHtml(), so a page never has two h1s or none")
    title = re.search(r"function titleHtml\(.*?\n  \}", js, re.S)
    assert title and "recipe-title" in title.group(0) and "recipe-main-title" in title.group(0) \
        and "recipe-title-text" in title.group(0), (
        "the page's title is the recipe page's title component (.recipe-title > "
        ".recipe-main-title > .recipe-title-text), not a heading style of its own")
    for path in (PAGE, MENU):
        outside = re.sub(r"<noscript>.*?</noscript>", "", path.read_text(encoding="utf-8"), flags=re.S)
        assert outside.count("<h1") <= 1, f"{path.name} has more than one <h1 outside its no-script line"
    assert "<h1" not in re.sub(r"<noscript>.*?</noscript>", "", PAGE.read_text(encoding="utf-8"), flags=re.S), (
        "food/shortlists.html must leave the h1 to shortlists-page.js: a second one in the markup makes two")


def test_the_header_link_is_the_about_link_in_everything_but_its_place():
    assert re.search(r'<a class="site-nav-icon-link site-about-link site-shortlists-link"', PICKER.read_text(encoding="utf-8")), (
        "the header's shortlists link must carry `??`'s own classes, so the two cannot be styled apart")
    scss = (ROOT / "_sass/food/_shortlist.scss").read_text(encoding="utf-8")
    rule = re.search(r"\n\.site-shortlists-link \{(.*?)\n\}", scss, re.S)
    assert rule, "found no .site-shortlists-link rule in _sass/food/_shortlist.scss: the scan is reading the wrong place"
    properties = re.findall(r"^\s*([a-z-]+):", re.sub(r"//.*", "", rule.group(1)), re.M)
    assert set(properties) <= {"margin-left", "display"}, (
        "the header link takes its look from `??` (shared/_layout.scss); its own rule may only "
        f"place it, but it declares {sorted(set(properties) - {'margin-left', 'display'})}")
    for path in STYLES:
        assert ".site-header" not in path.read_text(encoding="utf-8"), (
            f"{path.name} styles the site's header: its row keeps one width and place on every "
            "page, and the shortlists page may run past it")


def test_the_header_count_is_sized_apart_from_its_tick():
    assert '<span class="site-shortlists-count" data-shortlists-count></span></a>' in PICKER.read_text(encoding="utf-8"), (
        "the header link's count must be a span of its own inside the link: the tick keeps the "
        "height of `??` and only the count is smaller")
    script = (ROOT / "assets/js/shortlist-picker.js").read_text(encoding="utf-8")
    assert "querySelector('[data-shortlists-count]').textContent = V.headerText(count)" in script, (
        "shortlist-picker.js must write the count into the link's span; writing the link's own "
        "text removes the span and the count goes back to the size of `??`")
    scss = (ROOT / "_sass/food/_shortlist.scss").read_text(encoding="utf-8")
    rule = re.search(r"\n\.site-shortlists-count \{(.*?)\n\}", scss, re.S)
    assert rule, "found no .site-shortlists-count rule in _sass/food/_shortlist.scss: the scan is reading the wrong place"
    properties = set(re.findall(r"^\s*([a-z-]+):", re.sub(r"//.*", "", rule.group(1)), re.M))
    assert properties == {"font-size", "position", "top"}, (
        "the count differs from `??` in its size and its line and nothing else, but its rule "
        f"declares {sorted(properties)}")


@pytest.mark.parametrize("path", STYLES, ids=lambda p: p.name)
def test_the_shortlists_styles_name_no_colour_of_their_own(path):
    offenders = [f"{path.name}:{n}: {prop}: {value}" for n, prop, value in _declarations(path)
                 if re.search(r"#[0-9a-fA-F]{3,8}\b|\b(rgb|hsl)a?\(\s*\d|color\.(mix|adjust|scale)|lightness\.shift", value)]
    assert not offenders, (
        "every colour on the shortlists page is one of the palette's, by name; these mix or "
        f"spell out one of their own: {offenders}")


@pytest.mark.parametrize("path", STYLES, ids=lambda p: p.name)
def test_every_shortlists_font_size_is_one_the_site_already_uses(path):
    elsewhere = set()
    for other in (ROOT / "_sass").rglob("*.scss"):
        if other not in STYLES:
            elsewhere.update(value for _, prop, value in _declarations(other) if prop == "font-size")
    sizes = [(n, value) for n, prop, value in _declarations(path) if prop == "font-size"]
    assert sizes, f"found no font-size in {path.name}: the scan is reading the wrong place"
    offenders = [f"{path.name}:{n}: font-size: {value}" for n, value in sizes
                 if not value.startswith("$") and value not in elsewhere]
    assert not offenders, (
        "a font size here must be a token or a size some other stylesheet already sets, "
        f"so the page adds no near-duplicate: {offenders}")


@pytest.mark.parametrize("path", STYLES, ids=lambda p: p.name)
def test_nothing_on_the_shortlists_page_is_underlined(path):
    offenders = [f"{path.name}:{n}" for n, prop, value in _declarations(path)
                 if prop.startswith("text-decoration") and "underline" in value]
    assert not offenders, f"an action here is a .quiet-action, which has no underline; underlined at {offenders}"


def test_every_button_the_page_draws_is_a_known_control():
    known = {"quiet-action", "recipe-scale-step", "btn-tag", "reorder-grip", "shortlists-cross",
             "shortlists-share", "shortlists-title-name", "shortlists-list-link", "shortlists-menu-name", "shortlists-group-name", "shopping-list-untick"}
    sources = {p.name: p.read_text(encoding="utf-8") for p in (PAGE_JS, PAGE, MENU, PICKER)}
    found, offenders = 0, []
    for name, text in sources.items():
        for tag in re.findall(r"<button\b[^>]*", text):
            found += 1
            classes = set(re.findall(r"[\w-]+", (re.search(r'class="([^"]*)', tag) or [None, ""])[1]))
            if not classes & known:
                offenders.append(f"{name}: {tag[:90]}")
    assert found >= 12, "found fewer buttons than the page has: the scan is reading the wrong files"
    assert not offenders, (
        "a button on the shortlists page is the site's quiet action, scaler step or chip, or one "
        f"of the page's few drawn controls; these are none of them: {offenders}")


def test_the_cook_and_menu_boxes_are_the_shopping_lists_own_box():
    sheets = [*STYLES, ROOT / "_sass/food/_shopping-list.scss"]
    includes = {path.name: re.findall(r"@include shopping-tick\(([^)]*)\)", path.read_text(encoding="utf-8"))
                for path in sheets}
    assert all(len(found) == 1 for found in includes.values()), (
        f"each stylesheet draws its tick boxes with one shopping-tick include; found {includes}")
    assert len({found[0] for found in includes.values()}) == 1, (
        "the page's boxes and the picker's are the shopping list's own box, ticking pink: all "
        f"three includes must take the same colours, and they take {includes}")


def test_every_quiet_action_in_the_feature_is_pink():
    sources = {p.name: p.read_text(encoding="utf-8") for p in (PAGE_JS, PAGE, MENU, PICKER)}
    found, offenders = 0, []
    for name, text in sources.items():
        for match in re.finditer(r'class="([^"]*\bquiet-action\b[^"]*)"', text):
            found += 1
            if "quiet-action--pink" not in match.group(1).split():
                offenders.append(f'{name}: class="{match.group(1)}"')
    assert found >= 8, "found fewer quiet actions than the feature has: the scan is reading the wrong files"
    assert not offenders, (
        "every quiet action on the shortlists page, the menu page and in the picker wears the "
        f"link's pink (quiet-action--pink), as the menu card's do; these do not: {offenders}")


def test_a_row_and_a_dish_quote_one_portion_and_the_card_has_no_total():
    js = PAGE_JS.read_text(encoding="utf-8")
    shop = (ROOT / "assets/js/shortlists-shop.js").read_text(encoding="utf-8")
    assert "recipeCost(" in shop and "costOf(" in shop, (
        "a recipe's price on the shortlists page is the recipe page's own: one portion or one "
        "batch as written, from foodShoppingList.recipeCost and costOf (#1458)")
    assert "site.cost(" not in js, (
        "shortlists-page.js prices a recipe at its count (site.cost): a row and a dish quote one "
        "portion and do not move with the box (#1458); use site.each")
    assert "shortlists-menu-total" not in js and not re.search(r"shopping-list-total[^;]*menu", js), (
        "the menu card carries no total: only the shopping list keeps one (#1458)")
    assert js.count("shop.total(") == 1, (
        f"shortlists-page.js sums a cost in {js.count('shop.total(')} places: the shopping "
        "list's own total is the only sum the page shows")


def test_the_held_highlighters_are_every_drawing_but_4_and_7():
    js = (ROOT / "assets/js/decorations.js").read_text(encoding="utf-8")
    block = re.search(r"var HELD_SHAPES = \[(.*?)\];", js, re.S)
    assert block, "decorations.js no longer lists HELD_SHAPES: this test reads the cooked row's shapes from it"
    held = set(re.findall(r"'(highlighter-[\w-]+)'", block.group(1)))
    drawn = {p.stem for p in (ROOT / "assets/img/food/highlighters").glob("highlighter-*.svg")}
    wanted = {name for name in drawn if not re.fullmatch(r"highlighter-(4|7)(-flip)?", name)}
    assert held - drawn == set(), f"HELD_SHAPES names a drawing with no file: {sorted(held - drawn)}"
    assert held & (drawn - wanted) == set(), (
        f"HELD_SHAPES holds {sorted(held & (drawn - wanted))}: 4 and 7 are left out, flips included, "
        "because their middles thin to a waist once stretched")
    assert wanted - held == set(), (
        f"HELD_SHAPES leaves out {sorted(wanted - held)}: a cooked row draws from every drawing but 4 "
        "and 7, the flipped files included, so rows vary")


def test_the_header_link_and_copied_wear_the_drawn_tick():
    """What this feature adds to the tick's wearers. That no glyph is written
    and the drawing is one are tests/test_site_config.py's."""
    sheet = (ROOT / "_sass/food/_shortlist.scss").read_text(encoding="utf-8")
    assert re.search(r"\.site-shortlists-link::before \{\s*@include shopping-tick-mark\(", sheet), (
        "_shortlist.scss must draw the header link's tick with shopping-tick-mark, on its ::before")
    assert "classList.add('is-copied')" in (ROOT / "assets/js/menu-page.js").read_text(encoding="utf-8"), (
        "menu-page.js must mark the button `is-copied` while it reads \"copied\": the class is what draws its tick")
    page_sheet = (ROOT / "_sass/food/_shortlists-page.scss").read_text(encoding="utf-8")
    assert re.search(r"\.is-copied::before \{\s*@include shopping-tick-mark\(", page_sheet), (
        "_shortlists-page.scss must draw the tick before \"copied\" with shopping-tick-mark")
