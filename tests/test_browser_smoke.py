"""One headless-Chromium smoke test of both indexes, a recipe and a drink (#1200).

Nothing else in the suite executes a built page: the stub-DOM harness
(`tests/js/`) cannot see a `<script>` tag missing from the page, a script that
throws on a real DOM, or a layout that overflows. This checks console errors,
sideways overflow at the harness's two widths, and that each index lists rows
and a filter click changes its count. Pixel comparison, a11y and other
browsers are #1102. The pages come from conftest's `prod_site` build.

Every test takes the `chromium` fixture, which skips when Chromium cannot
LAUNCH, never on whether playwright imports: the binding installs without a
browser, so an import-based skip would run on a machine with none and fail
(DECISIONS §10, #1127). conftest names the skip at the end of the run and
test_suite_hygiene.py holds the tests to the fixture. CI installs Chromium
and sets `HT_REQUIRE_BROWSER=1`, which turns the skip into a failure.
"""
from __future__ import annotations

import functools
import http.server
import os
import pathlib
import re
import threading
import urllib.parse

import pytest

pytestmark = pytest.mark.shared

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASEURL = "/helen-triages"

# Where Chromium is, in scripts/browser/env.sh's order. This search wins over
# the image's own PLAYWRIGHT_BROWSERS_PATH: a worktree's install.sh copy exists
# because the image is older than the pin, which is when the image's path is
# the wrong one. Neither directory: the variable is left alone, which is right
# on a host whose `playwright install` used its default.
BROWSER_DIRS = (
    ROOT / "tmp" / "browser" / "ms-playwright",
    pathlib.Path("/opt/playwright/ms-playwright"),
)

# tools/dev/shoot.js's narrow and desktop viewports, not re-invented.
VIEWPORTS = {
    360: dict(viewport={"width": 360, "height": 780}, device_scale_factor=2,
              is_mobile=True, has_touch=True),
    1280: dict(viewport={"width": 1280, "height": 900}, device_scale_factor=1),
}

# Each index script's LAST statement is `window.addEventListener('pagehide',
# <this>)` -- MANUAL §10.2 calls it the canary. Seeing it registered means the
# script ran top to bottom, which a list merely being present cannot show: the
# rows are rendered by Liquid and are there with no script at all.
INDEXES = {
    "food": dict(url="/food/", canary="saveIndexMemory",
                 rows=".recipe-list > li", count="#recipe-count-n",
                 filters=".btn-tag, .btn-star"),
    "cocktails": dict(url="/cocktails/", canary="saveDrinksMemory",
                      rows=".drink-cards > li.drink-card", count="#drink-count-n",
                      filters=".btn-mood"),
}

RECORD_PAGEHIDE = """
window.__pagehide = [];
const add = window.addEventListener;
window.addEventListener = function (type, fn, opts) {
  if (type === 'pagehide') window.__pagehide.push(fn && fn.name);
  return add.call(this, type, fn, opts);
};
"""


def browsers_path(dirs=BROWSER_DIRS):
    """The PLAYWRIGHT_BROWSERS_PATH to launch with, or None to leave it alone."""
    for candidate in dirs:
        if candidate.is_dir():
            return str(candidate)
    return None


def _no_browser(reason):
    if os.environ.get("HT_REQUIRE_BROWSER"):
        pytest.fail(f"HT_REQUIRE_BROWSER is set and there is no browser: {reason}")
    pytest.skip(f"no launchable Chromium, so no browser smoke test: {reason}")


@pytest.fixture(scope="session")
def chromium():
    """One Chromium for the session, or a skip that says why there is none."""
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        _no_browser(f"the playwright package is not installed ({exc})")

    path = browsers_path()
    saved = os.environ.get("PLAYWRIGHT_BROWSERS_PATH")
    if path:
        # The driver is a subprocess that copies the environment when it
        # starts, so the variable is needed for exactly as long as the start.
        os.environ["PLAYWRIGHT_BROWSERS_PATH"] = path
    try:
        pw = sync_playwright().start()
    finally:
        if path:
            if saved is None:
                del os.environ["PLAYWRIGHT_BROWSERS_PATH"]
            else:
                os.environ["PLAYWRIGHT_BROWSERS_PATH"] = saved
    try:
        browser = pw.chromium.launch()
    except Exception as exc:  # the launch error IS the reason
        pw.stop()
        _no_browser(str(exc).strip().splitlines()[0])
    yield browser
    browser.close()
    pw.stop()


class _BaseurlHandler(http.server.SimpleHTTPRequestHandler):
    """Serve the build at BASEURL, as serve.sh's symlink does, so every
    relative_url on the page resolves. Anything outside BASEURL is a 404, and
    a missing address inside it is answered with 404.html, as Pages does."""

    def send_error(self, code, message=None, explain=None):
        if code != 404 or not self.path.startswith(BASEURL + "/"):
            return super().send_error(code, message, explain)
        body = (pathlib.Path(self.directory) / "404.html").read_bytes()
        self.send_response(404)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def translate_path(self, path):
        clean = urllib.parse.urlsplit(path).path
        if not clean.startswith(BASEURL + "/"):
            return str(pathlib.Path(self.directory) / "\0-outside-baseurl")
        return super().translate_path(clean[len(BASEURL):])

    def log_message(self, *args):
        pass


@pytest.fixture(scope="session")
def served(prod_site):
    handler = functools.partial(_BaseurlHandler, directory=str(prod_site))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{server.server_address[1]}{BASEURL}"
    server.shutdown()
    server.server_close()


def _first_page(prod_site, folder):
    pages = sorted((prod_site / folder / "recipes").glob("*/index.html"))
    assert pages, f"the production build has no pages under {folder}/recipes/"
    return "/" + str(pages[0].parent.relative_to(prod_site)) + "/"


class _Visit:
    """A page opened in a fresh context, collecting everything that went wrong."""

    def __init__(self, browser, base, url, width):
        self.url = url
        self.width = width
        self.context = browser.new_context(**VIEWPORTS[width])
        self.context.add_init_script(RECORD_PAGEHIDE)
        self.page = self.context.new_page()
        self.errors = []
        self.page.on("console", lambda m: m.type == "error"
                     and self.errors.append(f"console: {m.text}"))
        self.page.on("pageerror", lambda e: self.errors.append(f"uncaught: {e}"))
        self.page.goto(base + url, wait_until="load")

    def wait_for_script(self, canary):
        try:
            self.page.wait_for_function(
                "name => window.__pagehide.includes(name)", arg=canary,
                timeout=10_000)
        except Exception:
            pytest.fail(
                f"{self.url}: the index script never reached its last line -- "
                f"`pagehide` -> {canary} was not registered within 10s. A "
                f"<script> tag missing from the page, or a throw above the "
                f"canary. Errors seen:\n  " + ("\n  ".join(self.errors) or "none"))

    def overflow(self):
        # shoot.js's measure, deliberately: mobile emulation GROWS innerWidth
        # to fit the widest content, so `scrollWidth <= innerWidth` is true of
        # an overflowing phone page. Compare against the width asked for.
        return self.page.evaluate("""(vw) => {
          const docW = Math.max(document.documentElement.scrollWidth, window.innerWidth);
          if (docW <= vw) return null;
          const wide = [];
          for (const el of document.querySelectorAll('body *')) {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && (r.right > vw + 1 || r.left < -1))
              wide.push(`<${el.tagName.toLowerCase()} class="${String(el.getAttribute('class') || '').slice(0, 60)}"> right=${Math.round(r.right)}`);
          }
          return {docW, wide: wide.slice(0, 5)};
        }""", self.width)

    def close(self):
        self.context.close()


@pytest.fixture
def visit(chromium, served):
    opened = []

    def _open(url, width=1280):
        v = _Visit(chromium, served, url, width)
        opened.append(v)
        return v
    yield _open
    for v in opened:
        v.close()


def _settle(page):
    """Wait for the web fonts, then two frames for anything refitted to lay out."""
    page.evaluate("""() => document.fonts.ready.then(() => new Promise(
        done => requestAnimationFrame(() => requestAnimationFrame(done))))""")


# Pages with scripts of their own and nothing to wait for but the load: the
# cook timer and the temperature chart, the methods page's cut and weight, the
# rum and glasses references, about, each site's 404 by its path, and the
# shortlists page and a menu's page as a browser with no lists finds them.
FIXED_PAGES = {
    "shortlists": "/food/shortlists/",
    "a shared menu": "/food/menu/?menu=supper&names=1&course=mains:not-a-recipe-here",
    "internal temperatures": "/food/reference/internal-temperatures/",
    "cooking methods": "/food/reference/cooking-methods-and-timings/",
    "rum categories": "/cocktails/reference/rum-categories/",
    "glasses": "/cocktails/reference/glasses/",
    "about": "/about/",
    "food's 404": "/404.html",
    "cocktails' 404": "/cocktails/404.html",
}

PAGES = ("food index", "cocktails index", "a recipe", "a drink", *FIXED_PAGES)


def _url_of(which, prod_site):
    if which == "a recipe":
        return _first_page(prod_site, "food")
    if which == "a drink":
        return _first_page(prod_site, "cocktails")
    if which in FIXED_PAGES:
        url = FIXED_PAGES[which]
        built = prod_site / url.split("?")[0].strip("/")
        assert built.is_file() or (built / "index.html").is_file(), (
            f"the production build has no {url}: renamed or removed? Update "
            f"FIXED_PAGES rather than letting the smoke test skip a page.")
        return url
    return INDEXES[which.split()[0]]["url"]


@pytest.mark.parametrize("width", sorted(VIEWPORTS))
@pytest.mark.parametrize("which", PAGES)
def test_the_page_runs_clean_and_fits(chromium, visit, prod_site, which, width):
    url = _url_of(which, prod_site)
    v = visit(url, width)
    v.page.wait_for_load_state("networkidle")
    for name, index in INDEXES.items():
        if url == index["url"]:
            v.wait_for_script(index["canary"])

    assert not v.errors, (
        f"{url} at {width}px reported {len(v.errors)} error(s) in a real "
        f"browser:\n  " + "\n  ".join(v.errors)
    )
    # Measure the settled page: assets/js/card-name-fit.js refits the card
    # names on `document.fonts.ready`, which `networkidle` and the canary say
    # nothing about. One random universe deal is all this sees; every drink
    # is dealt by test_every_drink_dealt_into_the_universe_fits_a_phone.
    _settle(v.page)
    wide = v.overflow()
    assert wide is None, (
        f"{url} is {wide['docW']}px wide in a {width}px viewport -- it scrolls "
        f"sideways. Widest elements:\n  " + "\n  ".join(wide["wide"])
    )


@pytest.mark.parametrize("missing, word", [
    ("/cocktails/recipes/no-such-drink/?a=1#b", "COCKTAILS"),
    ("/food/recipes/no-such-dish/", "FOOD"),
    ("/nowhere/", "FOOD"),
])
def test_a_missing_address_gets_its_own_sites_404_and_stays_in_the_bar(chromium, visit, missing, word):
    """Pages serves the root 404.html for every missing address; a drink's
    must end on cocktails' page with the typed address still showing (#1658)."""
    v = visit(missing)
    v.page.wait_for_function(
        "w => document.querySelector('.site-logo-word').textContent.includes(w)", arg=word, timeout=5000)
    assert v.page.url.endswith(missing), f"the address bar reads {v.page.url}, not the address typed"
    assert _visible(v.page, ".not-found-number") == 1
    assert _visible(v.page, ".page-search") == 1
    assert _visible(v.page, ".site-nav-icons a") == 0, "a 404's doors are on the page, not in its header"


def _visible(page, selector):
    return page.evaluate(
        "s => [...document.querySelectorAll(s)].filter(e => e.checkVisibility()).length",
        selector)


@pytest.mark.parametrize("name", sorted(INDEXES))
def test_the_index_lists_rows_and_a_filter_changes_the_count(chromium, visit, name):
    index = INDEXES[name]
    v = visit(index["url"])
    v.wait_for_script(index["canary"])

    rows = _visible(v.page, index["rows"])
    assert rows > 0, (
        f"{index['url']}: its script ran to the end and no row of "
        f"{index['rows']!r} is visible"
    )

    count = v.page.locator(index["count"])
    before = count.inner_text()
    buttons = v.page.locator(index["filters"])
    tried = []
    changed = None
    for i in range(buttons.count()):
        button = buttons.nth(i)
        if not button.is_visible():
            continue
        label = button.inner_text().strip()
        button.click()
        assert button.get_attribute("aria-pressed") == "true", (
            f"{index['url']}: clicking {label!r} did not mark it pressed")
        after = count.inner_text()
        if after != before:
            changed = (label, after)
            break
        tried.append(label)
        button.click()           # un-choose it and try the next
    assert changed, (
        f"{index['url']}: no filter changed the survivor count from {before} "
        f"(tried {len(tried)}: {', '.join(tried[:8])})"
    )
    assert not v.errors, (
        f"{index['url']}: clicking {changed[0]!r} produced error(s):\n  "
        + "\n  ".join(v.errors)
    )


def test_every_recipe_and_drink_page_fits_a_phone(chromium, visit, prod_site):
    """test_the_page_runs_clean_and_fits loads one recipe and one drink; a
    fault in one page's data (a long badge row) shows on that page only, and
    26 recipes scrolled sideways unseen. Every page, at 360px."""
    pages = sorted(prod_site.glob("food/recipes/*/index.html")) \
        + sorted(prod_site.glob("cocktails/recipes/*/index.html"))
    assert len(pages) > 50, f"only {len(pages)} recipe and drink pages built"
    v = visit("/food/", 360)
    wide = []
    for path in pages:
        url = "/" + str(path.parent.relative_to(prod_site)) + "/"
        v.page.goto(v.page.url.split(BASEURL)[0] + BASEURL + url, wait_until="load")
        w = v.page.evaluate("document.documentElement.scrollWidth")
        if w > 360:
            wide.append(f"{url} is {w}px")
    assert not wide, (
        f"{len(wide)} of {len(pages)} pages scroll sideways at 360px:\n  "
        + "\n  ".join(wide[:12]))
    assert not v.errors, "page error(s):\n  " + "\n  ".join(v.errors[:8])


# Deals row `i` of the universe's pool through its own "deal again" button by
# steering the one Math.random() call the deal makes (assets/js/universe.js).
DEAL_ROW = """async (i) => {
  const s = document.querySelector('.universe');
  const rows = document.querySelectorAll(s.getAttribute('data-universe-rows'));
  const real = Math.random;
  Math.random = () => (i + 0.5) / rows.length;
  try { s.querySelector('.btn-universe-again').click(); } finally { Math.random = real; }
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  const word = s.querySelector('.universe-pick .drink-card-tape-word');
  return word ? word.textContent.trim().replace(/\\s+/g, ' ') : '?';
}"""


def test_every_drink_dealt_into_the_universe_fits_a_phone(chromium, visit):
    """The universe deals one drink at random, so a name too long for a phone
    shows only now and then (#1295). Deal every one at 360px."""
    v = visit("/cocktails/", 360)
    v.wait_for_script(INDEXES["cocktails"]["canary"])
    _settle(v.page)
    count = v.page.evaluate("""() => document.querySelectorAll(
        document.querySelector('.universe').getAttribute('data-universe-rows')).length""")
    assert count > 0, "/cocktails/: the universe has no rows to deal from"
    over = []
    for i in range(count):
        name = v.page.evaluate(DEAL_ROW, i)
        wide = v.overflow()
        if wide:
            over.append(f"{name}: page {wide['docW']}px; " + "; ".join(wide["wide"][:2]))
    assert not over, (
        f"/cocktails/ at 360px scrolls sideways with {len(over)} of {count} "
        f"drinks in the universe line:\n  " + "\n  ".join(over))
    assert not v.errors, "dealing produced error(s):\n  " + "\n  ".join(v.errors)


# Every width the footer is three columns at, from just above its stack
# breakpoint (600px, _sass/shared/_layout.scss) to the content column's cap.
FOOTER_WIDTHS = list(range(601, 961, 20))

# How many lines each footer label's own text takes. A Range over the text,
# not the element's box: the bracketed word is a flex item, one box however
# many lines its text wraps to.
FOOTER_LINES = """() => [...document.querySelectorAll(
    '.site-footer-ref a:not(.site-footer-ref-head), .site-footer-ref-word, '
    + '.site-footer-about a, .site-footer-license-line')].map(el => {
  const r = document.createRange();
  r.selectNodeContents(el);
  const tops = new Set([...r.getClientRects()].filter(b => b.width > 0)
    .map(b => Math.round(b.bottom)));
  return [el.textContent.trim().replace(/\\s+/g, ' '), tops.size];
}).filter(([, lines]) => lines > 1)"""


@pytest.mark.parametrize("url", ["/food/", "/cocktails/"])
def test_no_footer_label_breaks_inside_itself(chromium, visit, url):
    """A footer link, a column's bracketed word or one licence sentence is
    one unit: a squeezed column must never leave `]` on a line of its own
    (#1389)."""
    v = visit(url)
    _settle(v.page)
    broken = []
    for width in FOOTER_WIDTHS:
        v.page.set_viewport_size({"width": width, "height": 900})
        _settle(v.page)
        for text, lines in v.page.evaluate(FOOTER_LINES):
            broken.append(f"{width}px: {text!r} on {lines} lines")
    assert not broken, (
        f"{url}: a footer label wraps inside itself:\n  " + "\n  ".join(broken[:12]))


# --- Tick boxes on a recipe's ingredients (#1504) ------------------------------

TICK_LAYOUT = """() => [...document.querySelectorAll('.ingredients li.ingredient')].map(li => {
  const r = li.getBoundingClientRect();
  const box = li.querySelector('input.ingredient-tick');
  const b = box && box.checkVisibility() ? box.getBoundingClientRect() : null;
  return {left: Math.round(r.left), top: Math.round(r.top + window.scrollY), width: Math.round(r.width),
          box: b && {left: b.left, right: b.right}};
})"""

# Each switch under INGREDIENTS on one line: its words and track share a row,
# and nothing pokes past the page's right edge.
SWITCH_LINES = """() => [...document.querySelectorAll('.ingredient-switch')].flatMap(s => {
  const parts = [...s.children].map(p => p.getBoundingClientRect());
  const mid = r => (r.top + r.bottom) / 2;
  const level = parts.every(r => Math.abs(mid(r) - mid(parts[0])) < 3);
  const right = s.getBoundingClientRect().right;
  return level && right <= document.documentElement.clientWidth ? [] : [s.textContent];
})"""


def _recipe_pages_by_grouping(prod_site):
    """One published recipe whose ingredients are in groups and one whose are
    not: both lists are indented, and the boxes hang in that indent."""
    grouped = flat = None
    for path in sorted(prod_site.glob("food/recipes/*/index.html")):
        text = path.read_text(encoding="utf-8")
        if 'class="ingredients"' not in text:
            continue
        url = "/" + str(path.parent.relative_to(prod_site)) + "/"
        if "recipe-group-heading" in text:
            grouped = grouped or url
        else:
            flat = flat or url
    assert grouped and flat, f"no grouped ({grouped}) or ungrouped ({flat}) recipe built"
    return {"grouped": grouped, "ungrouped": flat}


@pytest.mark.parametrize("width", sorted(VIEWPORTS))
@pytest.mark.parametrize("kind", ["grouped", "ungrouped"])
def test_tick_boxes_appear_beside_the_lines_and_move_none(chromium, visit, prod_site, kind, width):
    """#1504. Helen: "don't move the ingredients when you show the tickboxes".
    Each box hangs left of its line and stays on screen; a tap on a line ticks
    it; the switch reads TICK BOXES OFF, a track, TICK BOXES ON, and turns on."""
    url = _recipe_pages_by_grouping(prod_site)[kind]
    v = visit(url, width)
    v.page.wait_for_load_state("networkidle")
    _settle(v.page)
    switch = v.page.locator(".ingredient-ticks[role=switch]")
    assert switch.get_attribute("aria-checked") == "false"
    broken = v.page.evaluate(SWITCH_LINES)
    assert not broken, f"{url} at {width}px: a switch breaks inside itself: {broken}"
    assert switch.locator(".ingredient-switch-off").inner_text().lower() == "tick boxes off"
    assert switch.locator(".ingredient-switch-on").inner_text().lower() == "tick boxes on"
    before = v.page.evaluate(TICK_LAYOUT)
    assert before, f"{url}: no ingredient lines"

    switch.click()
    _settle(v.page)
    assert switch.get_attribute("aria-checked") == "true"
    after = v.page.evaluate(TICK_LAYOUT)
    problems = []
    for i, (b, a) in enumerate(zip(before, after)):
        if (b["left"], b["top"], b["width"]) != (a["left"], a["top"], a["width"]):
            problems.append(f"line {i} moved: {b} -> {a}")
        if not a["box"]:
            problems.append(f"line {i} has no visible box")
        elif a["box"]["left"] < 0 or a["box"]["right"] > a["left"]:
            problems.append(f"line {i}'s box is not left of its line, on screen: {a['box']}")
    assert not problems, f"{url} at {width}px:\n  " + "\n  ".join(problems[:10])
    assert v.overflow() is None, f"{url} at {width}px scrolls sideways with the boxes on"

    v.page.locator(".ingredients li.ingredient").first.click(position={"x": 5, "y": 5})
    assert v.page.locator(".ingredients li.ingredient.is-ticked").count() == 1, (
        f"{url}: tapping the first line did not tick it")
    assert not v.errors, f"{url}: " + "\n  ".join(v.errors)


# --- Portions that fit (MANUAL §8.2) -----------------------------------------

# A decimal in front of anything but a weight, a volume or a length: "1.17
# tsp", "0.6 (about 360 g)", "1.2 large".
SILLY_AMOUNT = re.compile(
    r"^(?:about )?\d*\.\d+(?!\d)(?!\s*(?:g|kg|ml|l|litres?|oz|lb|cm)\b)")


def _serves_recipe_pages(prod_site):
    """Every published recipe whose scaler counts people, with that count."""
    pages = []
    for path in sorted(prod_site.glob("food/recipes/*/index.html")):
        text = path.read_text(encoding="utf-8")
        box = re.search(r'<input[^>]*class="recipe-scale-portions"[^>]*>', text)
        if not box or "data-made" in box.group(0):
            continue
        people = re.search(r'data-portions="(\d+)"', box.group(0))
        if people:
            pages.append(("/" + str(path.parent.relative_to(prod_site)) + "/",
                          int(people.group(1))))
    return pages


def test_no_count_of_people_shows_an_amount_nobody_measures(chromium, visit, prod_site):
    """#1617. Minus and plus skip a count of people that would need "1.17 tsp"
    or "0.6 cauliflower": pressed three times each way on the recipes for
    five, six and eight, which is where one more portion never fits."""
    pages = [(url, n) for url, n in _serves_recipe_pages(prod_site) if n in (5, 6, 8)]
    assert len(pages) >= 5, f"too few recipes for five, six or eight to test: {pages}"
    moved = 0
    for url, people in pages:
        v = visit(url)
        v.page.wait_for_load_state("networkidle")
        _settle(v.page)
        box = v.page.locator(".recipe-scale-portions")
        for button in (".recipe-scale-plus", ".recipe-scale-minus"):
            for _ in range(3):
                v.page.locator(button).click()
                silly = [a for a in v.page.evaluate(AMOUNTS) if SILLY_AMOUNT.search(a)]
                assert not silly, f"{url} for {box.input_value()}: {silly}"
                moved += box.input_value() != str(people)
        # A typed count that does not fit settles on the nearest that does.
        box.fill(str(people + 1))
        box.blur()
        silly = [a for a in v.page.evaluate(AMOUNTS) if SILLY_AMOUNT.search(a)]
        assert not silly, f"{url} typed {people + 1}, box {box.input_value()}: {silly}"
        assert not v.errors, f"{url}: " + "\n  ".join(v.errors)
    assert moved, "no press of minus or plus moved any box: the scaler did nothing"


def test_a_shortlisted_recipe_steps_through_the_counts_the_recipe_page_offers(
        chromium, visit, prod_site):
    """#1617. A cooked row on the shortlists page holds to the recipe page's
    rule: one press of + lands where the recipe page's plus does, and minus
    comes back the same way."""
    index = INDEXES["food"]
    people = 6
    skipping = []
    for url, serves in _serves_recipe_pages(prod_site):
        if serves != people or skipping:
            continue
        v = visit(url)
        v.page.wait_for_load_state("networkidle")
        _settle(v.page)
        v.page.locator(".recipe-scale-plus").click()
        after = int(v.page.locator(".recipe-scale-portions").input_value())
        if after != people + 1:
            skipping.append((url, after))
    assert skipping, "no recipe for six skips a count: nothing was tested"
    url, after = skipping[0]

    v = visit(index["url"])
    v.wait_for_script(index["canary"])
    slug = url.rstrip("/").split("/")[-1]
    v.page.goto(v.page.url.split("?")[0] + "?shortlist=" + slug)
    v.page.wait_for_url("**/food/shortlists/**")
    v.page.wait_for_selector("[data-act=keep-shared]")
    v.page.click("[data-act=keep-shared]")
    _settle(v.page)
    v.page.locator("input[data-chg=cook]").first.set_checked(True)
    _settle(v.page)
    count = v.page.locator(".shortlists-step-n").first
    assert count.inner_text() == str(people)
    v.page.locator("[data-act=more]").first.click()
    assert count.inner_text() == str(after), f"{url}: the row's count, one step up"
    v.page.locator("[data-act=less]").first.click()
    assert count.inner_text() == str(people), f"{url}: the row's count, one step back"
    assert not v.errors, f"{url}: " + "\n  ".join(v.errors)


# --- The IMPERIAL / METRIC switch (MANUAL §8.2) ------------------------------

AMOUNTS = """() => [...document.querySelectorAll('.ingredient-amount-number')]
  .map(s => s.textContent.trim())"""

IMPERIAL_AMOUNT = re.compile(r"\d\s*(oz|lb|fl oz|pints?)$")


def _recipe_page_by_imperial(prod_site, imperial):
    """A published, scalable recipe with an amount in ounces (or not)."""
    for path in sorted(prod_site.glob("food/recipes/*/index.html")):
        text = path.read_text(encoding="utf-8")
        if "recipe-scale-portions" not in text:
            continue
        if bool(re.search(r"\d (oz|lb)\s*</span>", text)) == imperial:
            return "/" + str(path.parent.relative_to(prod_site)) + "/"
    raise AssertionError(f"no recipe built with imperial={imperial}")


@pytest.mark.parametrize("width", sorted(VIEWPORTS))
def test_metric_switch_converts_the_imperial_amounts_and_back(chromium, visit, prod_site, width):
    """Helen: "imperial [toggle] metric, where imperial is the default. I cook
    in oz, but shop in g!" Metric holds when the recipe is scaled, and switching
    back puts the recipe's own words back."""
    url = _recipe_page_by_imperial(prod_site, True)
    v = visit(url, width)
    v.page.wait_for_load_state("networkidle")
    _settle(v.page)
    switch = v.page.locator(".ingredient-units")
    assert switch.get_attribute("aria-checked") == "false"
    # Helen: "tickbox switch on one line, imperial switch on the next line".
    ticks = v.page.locator(".ingredient-ticks").bounding_box()
    units = switch.bounding_box()
    assert units["y"] >= ticks["y"] + ticks["height"], (
        f"{url} at {width}px: the metric switch is not on the line below the tick switch")
    written = v.page.evaluate(AMOUNTS)
    assert any(IMPERIAL_AMOUNT.search(a) for a in written), f"{url}: {written}"

    switch.click()
    assert switch.get_attribute("aria-checked") == "true"
    metric = v.page.evaluate(AMOUNTS)
    left = [a for a in metric if IMPERIAL_AMOUNT.search(a)]
    assert not left, f"{url}: still imperial with metric on: {left}"

    v.page.locator(".recipe-scale-plus").click()
    scaled = v.page.evaluate(AMOUNTS)
    assert not [a for a in scaled if IMPERIAL_AMOUNT.search(a)], f"{url}: {scaled}"
    assert scaled != metric, f"{url}: scaling did nothing with metric on"
    v.page.locator(".recipe-scale-minus").click()

    switch.click()
    assert v.page.evaluate(AMOUNTS) == written, f"{url}: switching back is not as written"
    assert v.overflow() is None, f"{url} at {width}px scrolls sideways"
    assert not v.errors, f"{url}: " + "\n  ".join(v.errors)


def test_metric_switch_is_only_on_imperial_recipes(chromium, visit, prod_site):
    url = _recipe_page_by_imperial(prod_site, False)
    v = visit(url)
    v.page.wait_for_load_state("networkidle")
    assert v.page.locator(".ingredient-units").count() == 0, f"{url} has the switch"
    assert not v.errors, f"{url}: " + "\n  ".join(v.errors)


# --- The stock and spice hints (MANUAL §8.2) ----------------------------------

STOCK_LINE = re.compile(r"\d (?:ml|litres?)</span></span>\s*(?:chicken|vegetable|beef) stock")

def _recipe_with_stock_line(prod_site):
    """A published, scalable recipe with a line like "500 ml chicken stock"."""
    for path in sorted(prod_site.glob("food/recipes/*/index.html")):
        text = path.read_text(encoding="utf-8")
        if "recipe-scale-portions" in text and STOCK_LINE.search(text):
            return "/" + str(path.parent.relative_to(prod_site)) + "/"
    raise AssertionError("no scalable recipe with a stock line built")


@pytest.mark.parametrize("width", sorted(VIEWPORTS))
def test_a_stock_hint_opens_and_follows_the_scaler(chromium, visit, prod_site, width):
    """Helen: "where a recipe wants 500 ml stock, I'd like to know how many
    cubes/tsp to add to 500 ml water", in the ship key's pattern. The box is
    shut until the i is tapped, names the line's own volume, closes on its ×,
    and opened again after scaling, names the new volume."""
    url = _recipe_with_stock_line(prod_site)
    v = visit(url, width)
    v.page.wait_for_load_state("networkidle")
    _settle(v.page)
    stock = v.page.locator("li.ingredient:has(.ingredient-hint-open)", has_text="stock").first
    box = v.page.locator("dialog#ingredient-hint")
    assert box.count() == 1, f"{url}: no hint box"
    assert not box.is_visible(), f"{url}: the hint box is open before a tap"

    stock.locator(".ingredient-hint-open").click()
    assert box.is_visible(), f"{url}: tapping the i did not open the box"
    amount = stock.locator(".ingredient-amount-number").inner_text().strip()
    before = box.inner_text()
    assert f"In {amount} of boiling water" in before, f"{url}: {amount!r} not in {before!r}"
    assert "Kallo" in before and "Marigold" in before, f"{url}: {before!r}"
    assert v.overflow() is None, f"{url} at {width}px scrolls sideways with the box open"
    box.locator(".ingredient-hint-close").click()
    assert not box.is_visible(), f"{url}: the × did not close the box"

    v.page.locator(".recipe-scale-plus").click()
    stock.locator(".ingredient-hint-open").click()
    assert box.inner_text() != before, f"{url}: the box did not follow the scaler"
    assert not v.errors, f"{url}: " + "\n  ".join(v.errors)


OWN_OR_NOTE = re.compile(r'annotation-mark" aria-hidden="true"></span>or [\d½¼¾][^<]* ground ')

def _recipe_with_a_spice_line_stating_its_own_or(prod_site):
    """A published recipe with a note like "or 4 tsp ground coriander"."""
    for path in sorted(prod_site.glob("food/recipes/*/index.html")):
        if OWN_OR_NOTE.search(path.read_text(encoding="utf-8")):
            return "/" + str(path.parent.relative_to(prod_site)) + "/"
    raise AssertionError("no recipe with a spice line stating its own 'or' built")


def test_a_spice_line_that_states_its_own_or_has_no_hint(chromium, visit, prod_site):
    """Helen (#1617): "keep the 'or' and show no hint on a line that states
    its own". The note is read off the page, so only a browser sees it."""
    url = _recipe_with_a_spice_line_stating_its_own_or(prod_site)
    v = visit(url)
    v.page.wait_for_load_state("networkidle")
    _settle(v.page)
    note = v.page.locator(".ingredient-annotation", has_text=re.compile(r"\bor [\d½¼¾].* ground "))
    rows = v.page.locator("li.ingredient", has=note)
    assert rows.count(), f"{url}: no line with its own 'or'"
    assert rows.locator(".ingredient-hint-open").count() == 0, f"{url}: a hint beside the line's own 'or'"
    assert not v.errors, f"{url}: " + "\n  ".join(v.errors)


@pytest.mark.parametrize("width", sorted(VIEWPORTS))
def test_doneness_pressed_in_a_section_changes_the_page_and_keeps_its_place(chromium, visit, prod_site, width):
    """The doneness buttons are drawn again under each group heading whose rows
    answer to them, so the choice stays in sight down beef's long list (#1597).
    A level pressed in a section sets every control, the one at the top
    included, keeps the focus on the button pressed, and leaves the page where
    it was."""
    url = _url_of("cooking methods", prod_site) + "?protein=beef&weight=1.2"
    v = visit(url, width)
    v.page.wait_for_load_state("networkidle")
    _settle(v.page)
    sections = v.page.locator("#ct-method-groups .ct-group")
    choosers = v.page.locator("#ct-method-groups .ct-group-doneness")
    assert choosers.count() >= 2, f"{url}: {choosers.count()} group(s) carry the doneness buttons"
    assert choosers.count() < sections.count(), (
        f"{url}: every group carries the doneness buttons, the braises too, "
        "whose rows are tender at one temperature whatever is pressed")

    wanted = choosers.last.locator("button[data-level]").nth(1)
    level = wanted.get_attribute("data-level")
    wanted.scroll_into_view_if_needed()
    before = v.page.evaluate("window.scrollY")
    wanted.click()
    after = v.page.evaluate("window.scrollY")
    assert abs(after - before) <= 1, f"{url} at {width}px jumped from {before} to {after}"

    pressed = v.page.evaluate("""() => [...document.querySelectorAll(
        '#ct-doneness, #ct-method-groups .ct-group-doneness')].map(box =>
        (box.querySelector("button[aria-pressed='true']") || {dataset: {}}).dataset.level)""")
    assert set(pressed) == {level}, f"{url}: pressed {level!r}, the controls say {pressed}"
    focused = v.page.evaluate("""() => {
        const boxes = document.querySelectorAll('#ct-method-groups .ct-group-doneness');
        const at = document.activeElement;
        return [at && at.dataset.level, !!at && boxes[boxes.length - 1].contains(at)];
    }""")
    assert focused == [level, True], f"{url} at {width}px: focus is on {focused}"
    assert v.overflow() is None, f"{url} at {width}px scrolls sideways"
    assert not v.errors, f"{url}: " + "\n  ".join(v.errors)


def test_the_methods_page_draws_gammon_before_fresh_ham(chromium, visit, prod_site):
    """The page a cook reads: with "Ham or gammon" chosen, the first group is
    gammon's and the second the fresh ham's."""
    v = visit(_url_of("cooking methods", prod_site) + "?protein=ham")
    v.page.wait_for_load_state("networkidle")
    _settle(v.page)
    titles = v.page.locator("#ct-method-groups .ct-group-title").all_inner_texts()
    assert [t.strip().lower() for t in titles] == [
        "gammon (raw, cured)", "fresh ham (uncured pork leg)"], titles
    chosen = v.page.evaluate(
        "() => { const s = document.querySelector('#ct-protein'); "
        "return s.options[s.selectedIndex].text; }")
    assert chosen == "Ham or gammon", chosen
    assert not v.errors, "\n  ".join(v.errors)


# The first two shortlist controls' keys, and each key's slug for a shared link.
TWO_KEYS = """() => [...new Set([...document.querySelectorAll(
    '.btn-shortlist[data-shortlist-key]')].map(b => b.dataset.shortlistKey))]
  .slice(0, 2).map(k => k.replace(/\\/$/, '').split('/').pop().replace(/\\.html$/, ''))"""

# What the page says after "keep these": every count, and the marked controls.
KEPT = """() => ({
  counts: [...document.querySelectorAll('[data-shortlist-count]')].map(e => e.textContent),
  pressed: new Set([...document.querySelectorAll('.btn-shortlist.is-on')]
    .map(b => b.dataset.shortlistKey)).size,
})"""


# Food's index sends a shared link on to the shortlists page: the test below.
@pytest.mark.parametrize("which", ["cocktails"])
def test_keeping_a_shared_shortlist_counts_it_without_a_reload(chromium, visit, which):
    """"keep these" on a shared link saves the list and says so at once: the
    SHORTLISTED count and every row's own control, with no reload."""
    index = INDEXES[which]
    v = visit(index["url"])
    v.wait_for_script(index["canary"])
    slugs = v.page.evaluate(TWO_KEYS)
    assert len(slugs) == 2, slugs

    v.page.goto(v.page.url.split("?")[0] + "?shortlist=" + ",".join(slugs))
    v.wait_for_script(index["canary"])
    _settle(v.page)
    v.page.locator("[data-shared-shortlist-keep]").click()
    _settle(v.page)
    kept = v.page.evaluate(KEPT)
    assert kept["counts"] and set(kept["counts"]) == {"2"}, kept
    assert kept["pressed"] == 2, kept
    assert not v.errors, "\n  ".join(v.errors)


# What the shortlists page says after "keep these": the header's count, the
# lists on the left and the open list's rows.
KEPT_AS_A_LIST = """() => ({
  header: (document.querySelector('.site-shortlists-link:not([hidden])') || {}).textContent || '',
  named: (document.querySelector('.site-shortlists-link:not([hidden])') || document.body).getAttribute('aria-label'),
  lists: document.querySelectorAll('[data-shortlists-rail] [data-act=open]').length,
  rows: document.querySelectorAll('[data-shortlists-main] .shortlists-row').length,
  stored: JSON.parse(localStorage.getItem('htf-lists-food-v2') || '{"lists":[]}').lists
    .map(l => l.recipes.length),
})"""


def test_keeping_a_shared_shortlist_on_food_makes_a_list_without_a_reload(chromium, visit):
    """An old `food/?shortlist=` link opens on the shortlists page and saves
    nothing; "keep these" makes it a list and the header counts it at once."""
    index = INDEXES["food"]
    v = visit(index["url"])
    v.wait_for_script(index["canary"])
    slugs = v.page.evaluate(TWO_KEYS)
    assert len(slugs) == 2, slugs

    v.page.goto(v.page.url.split("?")[0] + "?shortlist=" + ",".join(slugs))
    v.page.wait_for_url("**/food/shortlists/**")
    v.page.wait_for_selector("[data-act=keep-shared]")
    before = v.page.evaluate(KEPT_AS_A_LIST)
    assert before["stored"] == [] and not before["header"], (
        f"opening a shared shortlist saved something before \"keep these\": {before}")

    v.page.click("[data-act=keep-shared]")
    _settle(v.page)
    kept = v.page.evaluate(KEPT_AS_A_LIST)
    assert kept["stored"] == [2], f"\"keep these\" should store one list of the link's 2 recipes: {kept}"
    assert (kept["header"].strip(), kept["named"]) == ("1", "shortlists (1)"), (
        f"the header should count the kept list at once, with no reload: {kept}")
    assert (kept["lists"], kept["rows"]) == (1, 2), (
        f"the page should show the kept list open with its 2 recipes: {kept}")
    assert not v.errors, "\n  ".join(v.errors)


# --- The keyboard (#1479) -----------------------------------------------------

# The focused element: where it is, and whether a reader can see it.
FOCUSED = """() => {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const r = el.getBoundingClientRect();
  return {
    tag: el.tagName, cls: String(el.getAttribute('class') || ''),
    text: el.textContent.trim().slice(0, 40), id: el.id,
    seen: el.checkVisibility() && r.width > 0 && r.height > 0 &&
          r.bottom > 0 && r.top < window.innerHeight &&
          r.right > 0 && r.left < window.innerWidth,
    inDialog: el.closest('dialog') ? el.closest('dialog').id : null,
  };
}"""

CHIPS = """s => [...document.querySelectorAll(s)]
  .filter(e => e.checkVisibility()).slice(0, 6).map(e => e.textContent.trim().slice(0, 40))"""


@pytest.mark.parametrize("width", sorted(VIEWPORTS))
def test_tab_walks_the_food_index_chips_in_order_on_screen(chromium, visit, width):
    """From the first filter chip, Tab lands on each next chip in turn, and
    each is on screen when it has focus."""
    index = INDEXES["food"]
    v = visit(index["url"], width)
    v.wait_for_script(index["canary"])
    _settle(v.page)
    chips = v.page.evaluate(CHIPS, index["filters"])
    assert len(chips) >= 3, f"{index['url']} at {width}px: only {chips} visible"

    v.page.locator(index["filters"]).filter(has_text=chips[0]).first.focus()
    reached = [v.page.evaluate(FOCUSED)]
    for _ in range(len(chips) - 1):
        v.page.keyboard.press("Tab")
        reached.append(v.page.evaluate(FOCUSED))
    unseen = [f for f in reached if not (f and f["seen"])]
    assert not unseen, f"at {width}px, focus went somewhere unseen: {unseen}"
    assert [f["text"] for f in reached] == chips, (
        f"at {width}px, Tab did not walk the chips in order:\n"
        f"  expected {chips}\n  reached  {[f['text'] for f in reached]}")
    assert not v.errors, "\n  ".join(v.errors)


@pytest.mark.parametrize("width", sorted(VIEWPORTS))
def test_the_search_dropdown_follows_the_arrow_keys(chromium, visit, width):
    """Typing opens the dropdown; ArrowDown marks each option in turn on screen,
    the box keeps focus and names it; Escape shuts the dropdown."""
    v = visit("/food/", width)
    v.wait_for_script(INDEXES["food"]["canary"])
    box = v.page.locator(".page-search-input")
    panel = v.page.locator("#page-search-results")
    box.focus()
    v.page.keyboard.type("chick")
    panel.wait_for(state="visible", timeout=10_000)
    options = v.page.locator("#page-search-results [role=option]")
    assert options.count() >= 2, f"at {width}px: {options.count()} options for 'chick'"

    for n in range(2):
        v.page.keyboard.press("ArrowDown")
        option = options.nth(n)
        assert box.get_attribute("aria-activedescendant") == option.get_attribute("id"), (
            f"at {width}px, ArrowDown {n + 1} did not mark option {n + 1}")
        assert "is-active" in (option.get_attribute("class") or "")
        assert option.is_visible() and option.bounding_box()["y"] < VIEWPORTS[width]["viewport"]["height"]
        focused = v.page.evaluate(FOCUSED)
        assert focused and "page-search-input" in focused["cls"], f"focus left the box: {focused}"

    v.page.keyboard.press("Escape")
    assert panel.is_hidden(), f"at {width}px, Escape did not shut the dropdown"
    assert box.get_attribute("aria-expanded") == "false"
    assert not v.errors, "\n  ".join(v.errors)


def _drink_with_ship_key(prod_site):
    for path in sorted((prod_site / "cocktails" / "recipes").glob("*/index.html")):
        if 'class="ship-key-open"' in path.read_text(encoding="utf-8"):
            return "/" + str(path.parent.relative_to(prod_site)) + "/"
    raise AssertionError("no drink page carries the ship key's (i)")


DIALOGS = {
    "ship key": ("ship-key", ".ship-key-open", _drink_with_ship_key),
    "stock hint": ("ingredient-hint", "li.ingredient .ingredient-hint-open", _recipe_with_stock_line),
}


@pytest.mark.parametrize("width", sorted(VIEWPORTS))
@pytest.mark.parametrize("which", sorted(DIALOGS))
def test_a_dialog_opened_from_the_keyboard_gives_focus_back(chromium, visit, prod_site, which, width):
    """Enter on the (i) opens its box with focus inside it; Escape closes it
    and focus is back on the (i) that opened it."""
    dialog_id, opener, find = DIALOGS[which]
    url = find(prod_site)
    v = visit(url, width)
    v.page.wait_for_load_state("networkidle")
    _settle(v.page)
    button = v.page.locator(opener).first
    dialog = v.page.locator(f"dialog#{dialog_id}")
    button.focus()
    v.page.keyboard.press("Enter")
    assert dialog.is_visible(), f"{url} at {width}px: Enter on the (i) did not open the {which}"
    inside = v.page.evaluate(FOCUSED)
    assert inside and inside["inDialog"] == dialog_id, (
        f"{url} at {width}px: focus is not inside the {which}: {inside}")
    assert inside["seen"], f"{url} at {width}px: the focused control is off screen: {inside}"

    v.page.keyboard.press("Escape")
    assert not dialog.is_visible(), f"{url} at {width}px: Escape did not close the {which}"
    assert button.evaluate("b => b === document.activeElement"), (
        f"{url} at {width}px: focus did not go back to the (i): "
        f"{v.page.evaluate(FOCUSED)}")
    assert not v.errors, f"{url}: " + "\n  ".join(v.errors)


# --- the title's rule, under its last line only --------------------------------

# The page's title is swapped for one of the test's own and the script run
# again, so no recipe's title decides what is tested. Its box is then set to
# the width its one line needs, less half of the overhang `.rule-last` adds.
ONLY_JUST_FITS = """async (words) => {
  const title = document.querySelector('.recipe-main-title');
  const text = document.createElement('span');
  text.className = 'recipe-title-text';
  text.textContent = words;
  title.querySelector('.recipe-title-text').replaceWith(text);
  title.style.maxWidth = 'none';
  title.style.textWrap = 'wrap';
  title.style.width = '5000px';
  const script = document.createElement('script');
  script.src = document.querySelector('script[src*="last-line-rule"]').src;
  await new Promise((done) => { script.onload = done; document.body.appendChild(script); });
  const again = () => {
    window.dispatchEvent(new Event('resize'));
    return new Promise((done) => setTimeout(done, 300));
  };
  const last = () => text.querySelector('.rule-last');
  const overhang = parseFloat(getComputedStyle(last()).paddingRight);
  title.style.width = (text.getBoundingClientRect().width - overhang / 2) + 'px';
  await again();
  return {
    overhang,
    last: last().textContent,
    lines: last().getClientRects().length,
    earlier: (text.querySelector('.rule-lines') || {}).textContent || '',
  };
}"""


@pytest.mark.parametrize("words, earlier, last", [
    ("A Title Of Several Words", "A Title Of Several ", "Words"),
    ("Two Half-Wellingtons", "Two Half-", "Wellingtons"),
])
def test_a_title_that_only_just_fits_wears_its_rule_under_one_line(chromium, visit, prod_site, words, earlier, last):
    """`.rule-last` runs past its lettering, so a title measured without it can
    wrap once it is inside, at a space or after a hyphen: the rule must still
    be under the last line alone."""
    url = _first_page(prod_site, "food")
    v = visit(url)
    _settle(v.page)
    got = v.page.evaluate(ONLY_JUST_FITS, words)
    assert got["overhang"] > 0, f"{url}: .rule-last has no overhang, so this test measures nothing: {got}"
    assert got["lines"] == 1, (
        f"{url}: the title \"{words}\" wears its rule under {got['lines']} lines "
        f"(.rule-last holds \"{got['last']}\"). last-line-rule.js must measure the last "
        "line inside .rule-last, where the rule's overhang is.")
    assert (got["earlier"], got["last"]) == (earlier, last), (
        f"{url}: \"{words}\" should split into \"{earlier}\" and \"{last}\" at the width "
        f"chosen, and split into \"{got['earlier']}\" and \"{got['last']}\"")
    assert not v.errors, f"{url}: " + "\n  ".join(v.errors)


COOKED_STROKES = """() => [...document.querySelectorAll('.shortlists-row.is-cook .highlighter-slot')].map(s => ({
  key: s.getAttribute('data-highlighter-key'),
  shape: s.getAttribute('data-highlighter-shape'),
  slices: s.querySelectorAll('svg').length,
  sits: ['left', 'right', 'nudge', 'tilt'].map(n => s.style.getPropertyValue('--highlighter-' + n)).join(' '),
}))"""

NAME_HEIGHT = """() => document.querySelector('.shortlists-row .shortlists-row-title').getBoundingClientRect().height"""

NARROWED = """() => {
  const name = document.querySelector('.shortlists-row.is-cook .shortlists-row-title > span');
  name.closest('.shortlists-row-main').style.maxWidth = '9em';
  HTF.highlightLines(name, name.closest('.shortlists-row').getAttribute('data-slug'));
  const boxes = [...name.querySelectorAll('.highlighted')];
  return {
    tops: new Set(boxes.map(b => Math.round(b.getBoundingClientRect().top))).size,
    boxes: boxes.length,
    slots: boxes.map(b => b.querySelectorAll('.highlighter-slot').length),
    text: name.textContent.replace(/\\s+/g, ' ').trim(),
    was: name.getAttribute('data-highlight-text'),
  };
}"""


LIST_NAMES = "() => HTF.lists.all().map(l => l.name + ':' + l.recipes.length)"


@pytest.mark.parametrize("typed, name", [("christmas canapes", "christmas canapes"), (None, "Shortlist")])
def test_the_first_shortlist_is_named_before_it_is_made(chromium, visit, prod_site, typed, name):
    """With no lists, "+ shortlist" makes nothing until a name is given or
    "Shortlist" is taken as it stands (#1656)."""
    v = visit(_first_page(prod_site, "food"))
    _settle(v.page)
    v.page.click(".page-actions .btn-shortlist")
    assert v.page.evaluate(LIST_NAMES) == [], "a list was made before it was named"
    box = v.page.locator(".shortlist-picker-name")
    assert box.input_value() == "Shortlist"
    assert not v.page.locator(".shortlist-picker-see").is_visible(), (
        "\"all shortlists\" leads to an empty page while there are none")
    if typed:
        v.page.keyboard.type(typed)
    v.page.keyboard.press("Enter")
    assert v.page.evaluate(LIST_NAMES) == [f"{name}:1"], (
        "the name box must be focused with its text selected, so typing replaces it")
    assert v.page.locator(".page-actions .btn-shortlist").inner_text().strip().lower() == name.lower()
    assert v.page.locator(".shortlist-picker-see").is_visible()
    assert not v.errors, "\n  ".join(v.errors)


def test_a_cooked_row_wears_a_held_stroke_on_each_line_and_moves_nothing(chromium, visit, prod_site):
    """Ticking "cook" draws a highlighter behind the name (#1603): three slices
    a line, the same stroke after every draw, and the name's box unmoved. The
    shopping view then draws what that one recipe buys."""
    v = visit(_first_page(prod_site, "food"))
    _settle(v.page)
    v.page.click(".page-actions .btn-shortlist")
    v.page.click(".shortlist-picker-form button")
    v.page.goto(v.page.url.split("/food/")[0] + "/food/shortlists/", wait_until="load")
    _settle(v.page)
    opener = v.page.locator("[data-act=open]")
    if opener.count():
        opener.first.click()
    before = v.page.evaluate(NAME_HEIGHT)
    v.page.check(".shortlists-row .shortlists-tick input")
    v.page.wait_for_selector(".shortlists-row.is-cook .highlighter-slot svg")
    after = v.page.evaluate(NAME_HEIGHT)
    assert abs(after - before) < 0.6, (
        f"ticking \"cook\" changed the height of the row's name from {before}px to {after}px: "
        "the highlighter must sit behind the letters and move nothing")

    strokes = v.page.evaluate(COOKED_STROKES)
    assert strokes, "a row ticked to cook has no .highlighter-slot: shortlists-page.js must call HTF.highlightLines"
    for s in strokes:
        assert s["slices"] == 3, (
            f"the stroke {s['key']} is drawn in {s['slices']} piece(s): a keyed slot holds its two "
            "ends and stretches only the middle, so it is three")
        assert s["shape"] and not re.fullmatch(r"highlighter-(4|7)(-flip)?", s["shape"]), (
            f"the stroke {s['key']} wears {s['shape']}: 4 and 7 thin to a waist when stretched and are left out")

    v.page.reload(wait_until="load")
    _settle(v.page)
    if v.page.locator("[data-act=open]").count():
        v.page.locator("[data-act=open]").first.click()
    v.page.wait_for_selector(".shortlists-row.is-cook .highlighter-slot svg")
    again = v.page.evaluate(COOKED_STROKES)
    assert again == strokes, (
        "a row's stroke changed when the page was loaded again: its shape and how it sits come "
        f"from the recipe's slug alone. Before: {strokes}. After: {again}")

    narrow = v.page.evaluate(NARROWED)
    assert narrow["tops"] > 1, f"the name did not wrap at 9em, so this test measures no second line: {narrow}"
    assert narrow["boxes"] == narrow["tops"] and set(narrow["slots"]) == {1}, (
        f"a wrapped name must wear one stroke per line: {narrow['tops']} lines, {narrow['boxes']} "
        f"boxes, slots per box {narrow['slots']}")
    assert narrow["text"] == narrow["was"], (
        f"splitting the name into lines changed its words: \"{narrow['was']}\" became \"{narrow['text']}\"")

    v.page.click('.shortlists-menu a[href="#shopping"]')
    v.page.wait_for_function("() => location.hash === '#shopping'")
    _settle(v.page)
    lines = v.page.locator(".shopping-list-row").count()
    assert lines, (
        "the shopping view, opened from the menu card with one recipe ticked to cook, lists no "
        "line: the view did not draw. Errors seen: " + ("; ".join(v.errors) or "none"))
    assert not v.errors, "/food/shortlists/: " + "\n  ".join(v.errors)
