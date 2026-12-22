"""What a `makes:` line counts (#1286, DECISIONS §8.2).

On a recipe whose yield is `makes:`, the recipe page's scaler counts the thing
made, never portions. `_plugins/food_yield.rb` reads the line; this file asks
it about every shape the collection writes.

Nothing here re-implements the parser: a Python copy of a Ruby rule is drift
that passes while the site is wrong. `scripts/food_yield.rb` runs the real
module over a list of strings, and one subprocess answers the whole file. The
module is plain Ruby with no Jekyll in it, so no build is needed.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

pytestmark = pytest.mark.food

ROOT = Path(__file__).resolve().parent.parent

# Every shape. The value is what the parser must return for the fields named;
# None means "no reading", which keeps the portions box.
COUNT = "count"
MEASURE = "measure"

CASES = {
    # --- a count of a named thing. A range reads as its lower number.
    "4–6 waffles, depending on your waffle iron":
        dict(kind=COUNT, base=4, low=4, high=6, stem="waffles", box="4", plus=False),
    "20–24 truffles": dict(kind=COUNT, base=20, stem="truffles", box="20"),
    "10–12 swans": dict(kind=COUNT, base=10, stem="swans", box="10"),
    "12 fairy cakes": dict(kind=COUNT, base=12, stem="fairy cakes", singular=False),
    "12 normal Yorkshire puddings":
        dict(kind=COUNT, base=12, stem="normal Yorkshire puddings"),
    "4 eggs": dict(kind=COUNT, base=4, stem="eggs"),
    "Estimated 24 cookies": dict(kind=COUNT, base=24, prefix="Estimated", stem="cookies"),
    "about 15 squares": dict(kind=COUNT, base=15, prefix="about", stem="squares"),
    # delias-classic-pancakes writes this line; a bare "about 8" names
    # nothing (below).
    "about 8 pancakes":
        dict(kind=COUNT, base=8, prefix="about", stem="pancakes", box="8", plus=False),
    # The thing ends at a comma, a bracket or an alternative.
    "1 large jar, or several small ones":
        dict(kind=COUNT, base=1, stem="large jar", singular=True),
    "2 pies (to serve 6)": dict(kind=COUNT, base=2, stem="pies"),
    "3 batches (total around 2.2 kg)": dict(kind=COUNT, base=3, stem="batches"),
    # The noun that takes the plural is the one before "of".
    "2 large rounds of 4": dict(kind=COUNT, base=2, stem="large rounds", rest=" of 4"),
    "1 batch of 18 buns": dict(kind=COUNT, base=1, stem="batch", rest=" of 18 buns", also=None),
    # A measure straight after the thing scales with it: 2 batches, about 200 g.
    "1 batch, about 100 g":
        dict(kind=COUNT, base=1, stem="batch", also={"prefix": "about", "base": 100, "unit": "g"}),
    "1 batch, about 100 g, for the curry":
        dict(kind=COUNT, stem="batch", also={"prefix": "about", "base": 100, "unit": "g"}),
    # Only a declared measure counts; "grand" is not grams.
    "1 batch, about 100 grand": dict(kind=COUNT, stem="batch", also=None),
    # Helen's words after a dash are never a measure.
    "1 batch — I mean, who cares, make double anyway": dict(kind=COUNT, stem="batch", also=None),

    # --- the lower number never lands on a half, so no reading starts as a
    # range of one.
    "4–7 buns": dict(kind=COUNT, base=4, low=4, high=7, box="4"),
    "24–28 rolls": dict(kind=COUNT, base=24, box="24"),
    "4 to 7 buns": dict(kind=COUNT, base=4, box="4"),

    # --- a trailing plus is kept: 64+, then 128+ ------------------------------
    "64+ tiny macarons":
        dict(kind=COUNT, base=64, stem="tiny macarons", box="64+", plus=True),

    # --- a number word at the start is a count --------------------------------
    "one 8-inch cake":
        dict(kind=COUNT, base=1, stem="8-inch cake", singular=True, times=True),
    "one double-layer 8-inch cake":
        dict(kind=COUNT, base=1, stem="double-layer 8-inch cake", times=False),
    "one 7-inch round cake": dict(kind=COUNT, base=1, stem="7-inch round cake", times=True),
    "one pie": dict(kind=COUNT, base=1, stem="pie", singular=True, times=False),
    # Helen: "enough marinade for 4 portions of fish", which scales to "for 8".
    "enough marinade for 4 portions of fish":
        dict(kind=COUNT, base=4, prefix="enough marinade for", stem="portions", rest=" of fish"),
    'one 9"-square tin': dict(kind=COUNT, base=1, stem='9"-square tin', times=True),
    "Two 8-inch cakes": dict(kind=COUNT, base=2, stem="8-inch cakes", singular=False),

    # --- a dozen is counted in dozens, and the word does not take a plural ----
    "1 dozen mince pies":
        dict(kind=COUNT, base=1, stem="dozen mince pies", invariable=True),
    "about 3 dozen": dict(kind=COUNT, base=3, prefix="about", stem="dozen", invariable=True),

    # --- a measure scales as its number: 950 ml, then 1900 ml -----------------
    "950 ml": dict(kind=MEASURE, base=950, unit="ml", prefix="", box="950"),
    "about 300 ml": dict(kind=MEASURE, base=300, unit="ml", prefix="about"),
    "approx. 75 g": dict(kind=MEASURE, base=75, unit="g", prefix="approx."),
    "approx. 140 g": dict(kind=MEASURE, base=140, unit="g", prefix="approx."),
    "About 750 ml": dict(kind=MEASURE, base=750, unit="ml", prefix="About"),
    "1 litre": dict(kind=MEASURE, base=1, unit="litre"),
    "about 2 kg (3 meals)": dict(kind=MEASURE, base=2, unit="kg"),
    "250 g, enough for approximately 8 ramen dishes": dict(kind=MEASURE, base=250, unit="g"),
    # A decimal measure, as Helen writes litres: the box holds it as written.
    "about 1.5 l, serving about 8": dict(kind=MEASURE, base=1.5, unit="l", prefix="about", box="1.5"),

    # --- no count at the start: the portions box stays, with its estimate -----
    "Some": None,
    "some": None,
    "I mean, who cares, make double anyway": None,
    "N/A, bring a spoon": None,
    "however many you make": None,
    "QQ": None,
    # A number word that is not the yield's count, because it is not first.
    "Plenty for two people": None,
    "Enough for one normal lemon meringue pie": None,
    "Enough to top my 1.5-l Pyrex dish (22 x 17 cm) — about one food processor bowl full": None,
    "slightly more than half as much as my spice blender will fit, hmph": None,
    "enough for that edge-brownie tin I made James buy me": None,
    # "8-inch" is never the count: a digit that runs into a hyphen is a name.
    "8-inch cake": None,
    # `a` is not a number word here.
    "a batch": None,

    # --- a count of nothing named: no word to put after the box ---------------
    # Unruled. "portions" is the one word it must not become, so these keep
    # the portions box until Helen says what the word is.
    "about 8": None,
    "18": None,
    "12–16": None,
    "around 10": None,
    "9 or 16": None,
    # --- shapes nobody writes, which the box could not hold -------------------
    "300–400 ml": None,
    "2.5 loaves": None,
}


def _ask(texts):
    """Run the real parser over `texts`. One subprocess, however many."""
    if shutil.which("ruby") is None:
        if os.environ.get("CI"):
            pytest.fail(
                "No ruby in CI, so _plugins/food_yield.rb cannot be asked "
                "anything and skipping would report green for the only check "
                "of what the scaler counts on a `makes:` recipe (#1286)."
            )
        pytest.skip("no ruby on this machine; the yield parser is Ruby")
    result = subprocess.run(
        ["ruby", "scripts/food_yield.rb", *texts],
        cwd=ROOT, capture_output=True, text=True, timeout=120,
    )
    assert result.returncode == 0, (
        "scripts/food_yield.rb failed:\n" + result.stdout[-2000:] + result.stderr[-2000:]
    )
    return json.loads(result.stdout)


def _front_matter(path: Path) -> dict:
    try:
        return yaml.safe_load(path.read_text(encoding="utf-8").split("---", 2)[1]) or {}
    except (IndexError, yaml.YAMLError):
        return {}


def _makes(folder):
    out = {}
    for path in sorted((ROOT / folder).rglob("*.md")):
        if ".git" in path.parts or path.name == "README.md":
            continue
        makes = _front_matter(path).get("makes")
        if makes not in (None, ""):
            out[path.stem] = str(makes)
    return out


PUBLISHED = _makes("_food_recipes")
DRAFTS = _makes("_food_drafts") if (ROOT / "_food_drafts").is_dir() else {}


@pytest.fixture(scope="module")
def readings():
    return _ask(sorted(set(CASES) | set(PUBLISHED.values()) | set(DRAFTS.values())))


@pytest.mark.parametrize("text", sorted(CASES))
def test_a_makes_line_is_read_as_what_it_counts(readings, text):
    """Each shape, against the fields that matter for it."""
    want, got = CASES[text], readings[text]
    if want is None:
        assert got is None, (
            f"`makes: {text!r}` must have NO reading, so the page keeps the "
            f"portions box; the parser returned {got}."
        )
    else:
        assert got is not None, f"`makes: {text!r}` was not read at all."
        wrong = {k: (got.get(k), v) for k, v in want.items() if got.get(k) != v}
        assert not wrong, (
            f"`makes: {text!r}` was misread. field: (got, wanted) -> {wrong}"
        )


def test_makes_is_never_read_as_people():
    """The rule #1286 must not weaken: 950 ml is not 950 portions.

    `portions_for` in _plugins/food_shopping.rb decides how many a recipe
    feeds, from `serves:` alone, and must not look at `makes:` at all;
    `made_for` is a second and separate answer. Checked in the source because
    the alternative is a build.
    """
    source = (ROOT / "_plugins" / "food_shopping.rb").read_text(encoding="utf-8")
    start = source.index("def portions_for(doc)")
    body = source[start:source.index("\n    end\n", start)]
    code = "\n".join(line.split("#", 1)[0] for line in body.splitlines())
    assert "makes" not in code, (
        "`portions_for` in _plugins/food_shopping.rb now reads `makes:`. A "
        "yield is never a head count -- `made_for` counts the thing made."
    )
    assert 'doc.data["made"] = made_for(doc, yields)' in source, (
        "_plugins/food_shopping.rb no longer hangs `made` on each recipe, so "
        "every `makes:` recipe is back to saying portions (#1286)."
    )


def test_every_published_makes_line_is_read(readings):
    """A published `makes:` that the reader cannot count has no scaler at all,
    since there is no estimate to fall back on (DECISIONS §4). Write it as a
    count of a named thing: "1 batch — <her words>"."""
    unread = sorted(f"{slug}: {text!r}" for slug, text in PUBLISHED.items()
                    if readings[text] is None)
    assert not unread, (
        "these published `makes:` lines open with no count, so the page offers "
        "no scaler:\n  " + "\n  ".join(unread)
    )


def test_every_reading_starts_from_a_whole_number_or_a_range_of_one(readings):
    """Every real line, published and drafts, reads to a box the page can show.

    A count shows a whole number, or a range of one ("5–6") for a figure on a
    half; a `makes:` range reads as its lower number, so no real line starts
    on a half. A measure shows its figure as written: "about 1.5 l" is 1.5.
    """
    problems = []
    for text in sorted(set(PUBLISHED.values()) | set(DRAFTS.values())):
        got = readings[text]
        if got is None:
            continue
        base = got["base"]
        if got["kind"] == MEASURE:
            if not base > 0 or got["box"] != str(base):
                problems.append(f"{text!r}: measure {base} shown as {got['box']!r}")
        elif base < 1 or (base * 2) != int(base * 2):
            problems.append(f"{text!r}: base {base}")
        elif base != int(base) and got["box"] != f"{int(base)}–{int(base) + 1}":
            problems.append(f"{text!r}: base {base} shown as {got['box']!r}")
        elif base == int(base) and got["box"].rstrip("+") != str(int(base)):
            problems.append(f"{text!r}: base {base} shown as {got['box']!r}")
    assert not problems, "a `makes:` reading the box cannot hold:\n  " + "\n  ".join(problems)


# ---- The half step: half a recipe, where the numbers halve sanely (§8.2) ----
# _plugins/food_half_recipe.rb judges it at build time. As above, the real
# judge is asked, through scripts/food_yield.rb --half, once.

def _recipe(makes, items, serves=None):
    return {"makes": makes, "serves": serves,
            "ingredient_groups": [{"items": [
                {"amount": a, "item": i} if a is not None else {"item": i}
                for a, i in items]}]}


# name: (recipe, offered a half?, a word the reason must contain or None)
HALF_CASES = {
    # --- weights and volumes always halve ------------------------------------
    "grams and ml": (_recipe("12 buns", [("125 g", "butter"), ("313 ml", "milk"),
                                         ("1.2 kg", "flour"), ("1 litre", "stock")]), True, None),
    # --- spoons halve down to an eighth, no further --------------------------
    "quarter tsp": (_recipe("12 buns", [("¼ tsp", "salt"), ("1½ tbsp", "oil")]), True, None),
    "eighth tsp": (_recipe("12 buns", [("⅛ tsp", "black pepper")]), False, "eighth"),
    "third cup": (_recipe("12 buns", [("⅓ cup", "milk")]), False, "quarter cup"),
    # --- a cup goes down to a quarter and no further -------------------------
    # The waffles: 1¾ cups halved is "⅞ cups".
    "one and three quarter cups": (_recipe("12 buns", [("1¾ cups", "milk")]), False, "quarter cup"),
    "quarter cup": (_recipe("12 buns", [("¼ cup", "oil")]), False, "quarter cup"),
    "half cup": (_recipe("12 buns", [("½ cup", "oil"), ("2 cups", "flour")]), True, None),
    "the waffles": (_recipe("4–6 waffles", [("2 large", "eggs"), ("1¾ cups", "whole milk"),
                                            ("½ cup", "groundnut oil")]), False, "1¾ cups"),
    "heaped tbsp": (_recipe("12 buns", [("1 heaped tbsp", "tomato purée")]), True, None),
    "bracket restates": (_recipe("12 buns", [("1 tbsp (6 g)", "cloves")]), True, None),
    # --- a count halves only if even, or halvable ----------------------------
    "two eggs": (_recipe("12 buns", [("2 large", "eggs")]), True, None),
    "three eggs": (_recipe("12 buns", [("3 large", "eggs")]), False, "3 large eggs"),
    "one egg": (_recipe("12 buns", [("1", "egg yolk")]), False, "does not halve"),
    "one lemon": (_recipe("12 buns", [("1", "lemon, zest and juice")]), True, None),
    "one large onion": (_recipe("12 buns", [("1 large", "onion, diced")]), True, None),
    "three garlic cloves": (_recipe("12 buns", [("3 cloves", "garlic")]), True, None),
    # --- halvable: leaf, star anise, nutmeg, stock cube, sachet, tin, jar -----
    "half a nutmeg": (_recipe("12 buns", [("½ small", "whole nutmeg")]), True, None),
    "one star anise": (_recipe("12 buns", [("1 large", "star anise")]), True, None),
    "three bay leaves": (_recipe("12 buns", [("3", "dried bay leaves, torn")]), True, None),
    "one stock cube": (_recipe("12 buns", [("1", "chicken stock cube")]), True, None),
    "one sachet": (_recipe("12 buns", [("1 x 7 g sachet", "dried yeast")]), True, None),
    "one jar of an ingredient": (_recipe("12 buns", [("1 jar", "roasted peppers")]), True, None),
    # --- not halvable, and the lot of another recipe --------------------------
    "one lot": (_recipe("950 ml", [("1 lot", "[sweet cream base](../x/)")]), False, "does not halve"),
    "three cardamom pods": (_recipe("12 buns", [("3 (3 g)", "black cardamom pods")]), False, "does not halve"),
    "one sprig": (_recipe("12 buns", [("1 sprig", "rosemary")]), False, "does not halve"),
    "one tin": (_recipe("12 buns", [("1 x 400 g", "tin tomatoes")]), True, None),
    "one can": (_recipe("12 buns", [("1 x 400 g can", "chickpeas")]), False, "does not halve"),
    "two tins": (_recipe("12 buns", [("2 x 400 g cans", "chickpeas")]), True, None),
    "a range of eggs": (_recipe("12 buns", [("2–3", "eggs")]), False, "does not halve"),
    # --- what does not scale cannot object -----------------------------------
    "no amount": (_recipe("12 buns", [(None, "salt, to taste"), ("some", "pepper")]), True, None),
    "by-eye measures": (_recipe("12 buns", [("1 handful", "parsley"), ("1 pinch", "salt")]), True, None),
    # --- the yield has to halve too ------------------------------------------
    # A round thing never halves: Helen, "the human brain cannot handle
    # volumes that include pi". One of it refuses on the yield.
    "one cake": (_recipe("one 8-inch cake", [("200 g", "flour")]), False, "less than one"),
    "one cake, slices in brackets": (_recipe("one 20-cm cake (about 10 slices)", [("200 g", "flour")]), False, "less than one"),
    "one trifle bowl": (_recipe("one 24-cm trifle bowl (about 15 portions)", [("200 g", "cream")]), False, "less than one"),
    # One whole bird or joint, with nothing else that would refuse (#1561).
    "one turkey": (_recipe("1 turkey", [("375 g", "butter")]), False, "less than one"),
    "one goose, sized": (_recipe("1 goose (about 5 kg)", [("1 tbsp", "salt")]), False, "less than one"),
    "one leg of lamb": (_recipe("1 leg of lamb", [("200 ml", "stock")]), False, "less than one"),
    "one gammon joint": (_recipe("one gammon joint", [("60 ml", "treacle")]), False, "less than one"),
    "one jar": (_recipe("1 jar", [("200 g", "sugar")]), False, "less than one"),
    "one dozen": (_recipe("1 dozen mince pies", [("200 g", "flour")]), False, "less than one"),
    "one litre": (_recipe("1 litre", [("200 g", "bones")]), False, "less than one"),
    "four waffles": (_recipe("4–6 waffles", [("2 large", "eggs")]), True, None),
    "two burgers": (_recipe("2 burgers", [("200 g", "mince")]), True, None),
    "odd ml": (_recipe("125 ml", [("50 ml", "soy sauce")]), True, None),
    # A batch is mixture, not an object: ½ batch is offered (scaling.yml
    # `halvable_yields`), and a line that will not halve still refuses it.
    "one batch": (_recipe("1 batch — your words", [("200 g", "sugar")]), True, "half a batch"),
    "one batch, one egg": (_recipe("1 batch", [("1", "egg yolk")]), False, "does not halve"),
    # --- nothing countable: no yield, so no half -----------------------------
    "some": (_recipe("Some", [("200 g", "sugar")]), False, "no yield"),
}

# The published `makes:` recipes that are offered a half step; the rest are
# not. Named, because a recipe joining or leaving the list changes what
# Helen's page offers. henrys-sunday-waffles is absent on her ruling (§8.2),
# reached by the cup rule (1¾ cups halves to ⅞) and not by naming the recipe.
GETS_A_HALF_STEP = {
    "ajitsuke-tamago", "ben-jerrys-sweet-cream-base-1", "ben-jerrys-sweet-cream-base-2",
    "ben-jerrys-sweet-cream-base-3", "bens-chocolate-ice-cream",
    # "1 batch": half a batch is offered where every line halves (#1089).
    "caramel", "cherry-glaze",
    # `half_steps: true`: Helen's word that it scales by halves (§8.2).
    "clementine-syllabub-cranberry",
    "chocolate-ganache", "christmas-chutney-dates-cranberries-clementines", "delias-classic-pancakes", "five-spice-powder",
    "florentines", "gluten-free-crumble-topping", "grandmas-fairy-cakes",
    "henrys-blackberry-gelato-sicilian-style", "henrys-dark-chocolate-almond-truffles",
    "jerrys-chocolate-ice-cream", "macarons", "mixed-spice-powder",
    "mrs-nicholsons-creme-patissiere",
    "mrs-nicholsons-yorkshire-puddings", "pear-shrub",
    "sticky-soy-miso-dipping-sauce",
    "sweet-potato-chocolate-brownies", "teriyaki-marinade-or-glaze", "teriyaki-sauce",
    "wagamama-teriyaki-sauce",
    "wagamama-yakitori-sauce",
}


@pytest.fixture(scope="module")
def verdicts():
    if shutil.which("ruby") is None:
        if os.environ.get("CI"):
            pytest.fail("No ruby in CI, so the half-recipe judge cannot be asked (#1286).")
        pytest.skip("no ruby on this machine; the half-recipe judge is Ruby")
    recipes = [dict(recipe, key="case:" + name) for name, (recipe, _ok, _why) in HALF_CASES.items()]
    for path in sorted((ROOT / "_food_recipes").glob("*.md")):
        fm = _front_matter(path)
        if fm.get("makes") in (None, ""):
            continue
        recipes.append({"key": "published:" + path.stem, "makes": str(fm["makes"]),
                        "serves": fm.get("serves"),
                        "ingredient_groups": fm.get("ingredient_groups")})
    scratch = ROOT / "tmp"
    scratch.mkdir(exist_ok=True)
    handoff = scratch / f"half-recipe-{os.getpid()}.json"
    handoff.write_text(json.dumps(recipes, ensure_ascii=False, default=str), encoding="utf-8")
    try:
        result = subprocess.run(
            ["ruby", "scripts/food_yield.rb", "--half", str(handoff.relative_to(ROOT))],
            cwd=ROOT, capture_output=True, text=True, timeout=120,
        )
    finally:
        handoff.unlink(missing_ok=True)
    assert result.returncode == 0, (
        "scripts/food_yield.rb --half failed:\n" + result.stdout[-2000:] + result.stderr[-2000:]
    )
    return json.loads(result.stdout)


@pytest.mark.parametrize("name", sorted(HALF_CASES))
def test_the_half_step_is_offered_only_where_halving_is_sane(verdicts, name):
    _recipe_, want, reason = HALF_CASES[name]
    got = verdicts["case:" + name]["half"]
    assert got["ok"] is want, (
        f"{name}: the judge said {'yes' if got['ok'] else 'no'} to a half "
        f"recipe ({got['why']}); it should say {'yes' if want else 'no'}."
    )
    assert reason is None or reason in got["why"], (
        f"{name}: the judge's reason should mention {reason!r}; it gave {got['why']!r}."
    )


def test_half_steps_never_halves_one_whole_thing(readings):
    """`half_steps: true` skips the judge, so on `makes: "1 turkey"` it would
    offer half a turkey (#1561). It is for a yield that divides: a measure, a
    batch, or several of a thing."""
    scanned, halved = 0, []
    for folder in ("_food_recipes", "_food_drafts"):
        for path in sorted((ROOT / folder).rglob("*.md")):
            fm = _front_matter(path)
            made = readings.get(str(fm.get("makes")))
            if not made:
                continue
            scanned += 1
            if (fm.get("half_steps") is True and made["kind"] == COUNT
                    and made["base"] == 1 and made["stem"].split()[-1] != "batch"):
                halved.append(f"{path.relative_to(ROOT)}: makes {fm['makes']!r}")
    assert scanned > 30, f"only {scanned} `makes:` recipes were read; the scan is broken."
    assert not halved, (
        "`half_steps: true` offers half of one whole thing. Take the flag off:\n  "
        + "\n  ".join(halved))


def test_the_published_recipes_offered_a_half_step_are_the_listed_ones(verdicts):
    # As _plugins/food_shopping.rb does: `half_steps: true` is offered unjudged.
    flagged = {"published:" + path.stem for path in (ROOT / "_food_recipes").glob("*.md")
               if _front_matter(path).get("half_steps") is True}
    offered = {key.split(":", 1)[1] for key, v in verdicts.items()
               if key.startswith("published:") and (v["half"]["ok"] or key in flagged)}
    refused = {key.split(":", 1)[1]: v["half"]["why"] for key, v in verdicts.items()
               if key.startswith("published:") and not (v["half"]["ok"] or key in flagged)}
    assert len(offered) + len(refused) > 30, (
        f"only {len(offered) + len(refused)} published `makes:` recipes were "
        f"judged; the scan has stopped finding them."
    )
    assert offered == GETS_A_HALF_STEP, (
        "The published recipes offered a half step are not the listed set.\n"
        f"  now offered, not listed: {sorted(offered - GETS_A_HALF_STEP)}\n"
        f"  listed, now refused:     "
        f"{sorted((s, refused.get(s)) for s in GETS_A_HALF_STEP - offered)}\n"
        "If that is intended, update GETS_A_HALF_STEP and tell Helen which "
        "page gained or lost its ½."
    )
