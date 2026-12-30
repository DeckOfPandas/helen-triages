"""What a food recipe costs: the data and the matcher (#1458, DECISIONS §8.2).

`_data/food/costs.yml` holds keyword price ranges and the unit table, a
researched unit naming its food's shop prices in `price_research.yml`;
`_plugins/food_costs.rb` matches each shopping-list ingredient to a rate at
build, and assets/js/food-shopping-list.js multiplies
(tests/js/food-shopping-list.test.js). The matcher is asked through
scripts/food_costs.rb, never restated in Python.
"""
from __future__ import annotations

import datetime
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

pytestmark = pytest.mark.food

ROOT = Path(__file__).resolve().parent.parent
COSTS = yaml.safe_load((ROOT / "_data" / "food" / "costs.yml").read_text(encoding="utf-8"))
RESEARCH_FILE = yaml.safe_load(
    (ROOT / "_data" / "food" / "price_research.yml").read_text(encoding="utf-8"))
RESEARCH = RESEARCH_FILE["foods"]
FAMILIES = {"g", "ml", "each", "pack", "free"}
BASES = {"kg", "l", "each", "pack"}


def _fold(word: str) -> str:
    return " ".join(str(word).replace("’", "'").lower().split())


def test_the_prices_were_checked_within_two_years():
    """A price decays. The fix is re-reading the prices against a shop, never
    moving the date alone (the cocktail file's rule, #749)."""
    raw = COSTS.get("checked")
    checked = datetime.date.fromisoformat(str(raw))
    age = (datetime.date.today() - checked).days
    assert age <= 730, (
        f"_data/food/costs.yml says its prices were checked on {checked}, "
        f"{age} days ago. Re-read them and move `checked:` forward."
    )


def test_the_research_was_checked_within_two_years():
    checked = datetime.date.fromisoformat(str(RESEARCH_FILE.get("checked")))
    age = (datetime.date.today() - checked).days
    assert age <= 730, (
        f"_data/food/price_research.yml was checked on {checked}, {age} days "
        "ago. Re-read the prices against shops and move `checked:` forward.")


def test_every_researched_price_is_a_positive_number_then_its_shop():
    bad = []
    for food, entry in RESEARCH.items():
        if not isinstance(entry, dict):
            bad.append(f"{food}: {entry!r} is not a mapping of unit to prices")
            continue
        for unit, prices in entry.items():
            if unit == "thin":
                if prices is not True:
                    bad.append(f"{food}: thin {prices!r} must be true or absent")
                continue
            if unit == "note":
                continue
            if unit in ("found", "links"):
                continue  # test_a_hard_to_find_foods_links_are_dated
            if unit not in BASES and unit not in COSTS["units"] and unit not in ("head", "cm"):
                bad.append(f"{food}: unit {unit!r} is neither a base nor a declared unit")
            if not isinstance(prices, list) or not prices:
                bad.append(f"{food}: {unit} is not a list of prices")
                continue
            for item in prices:
                number, _, shop = str(item).partition(" ")
                try:
                    ok = float(number) > 0 and shop.strip()
                except ValueError:
                    ok = False
                if not ok:
                    bad.append(f"{food}: {unit} {item!r} is not '<price> <shop>'")
    assert not bad, "_data/food/price_research.yml:\n  " + "\n  ".join(bad)


def test_a_hard_to_find_foods_links_are_dated():
    """`links` are the shop pages its prices were read on, `found` the day: a
    dead link is still worth the shop's name, and an undated price is not."""
    linked = {food: entry for food, entry in RESEARCH.items()
              if "links" in entry or "found" in entry}
    assert linked, "no food in price_research.yml keeps its links"
    bad = []
    for food, entry in linked.items():
        links = entry.get("links")
        if not isinstance(links, list) or not links or not all(
                str(link).startswith("https://") for link in links):
            bad.append(f"{food}: links {links!r} is not a list of https addresses")
        try:
            datetime.date.fromisoformat(str(entry.get("found")))
        except ValueError:
            bad.append(f"{food}: found {entry.get('found')!r} is not a date")
    assert not bad, "_data/food/price_research.yml:\n  " + "\n  ".join(bad)


def _bracket(vals):
    """The rule in MANUAL §8.2, from Python's own quartiles, so the plugin's
    arithmetic is checked against an independent one."""
    import statistics
    if len(vals) >= 6:
        q1, _, q3 = statistics.quantiles(vals, n=4, method="inclusive")
        return [q1, q3]
    return [min(vals), max(vals)]


def test_a_researched_unit_is_priced_from_its_research_bracket():
    """Every costs.yml unit that names a food gets, at build, that food's
    bracket in its base unit (to the penny, as the plugin rounds). The base
    unit is per g and per ml: the browser multiplies a total in grams by the
    rate, so a kilo price left unconverted would print a thousand times over."""
    rows = {word: row for word, row in COSTS["prices"].items()
            if any(isinstance(v, str) for v in row.values())}
    assert rows, "no costs.yml row reads from price_research.yml"
    answers = _ask(list(rows))
    wrong = []
    for word, row in rows.items():
        for unit, food in row.items():
            if not isinstance(food, str) or unit in ("confidence", "weighs"):
                continue
            vals = [float(str(p).split(" ", 1)[0]) for p in RESEARCH[food][unit]]
            base, per = {"kg": ("g", 1000), "l": ("ml", 1000)}.get(unit, (unit, 1))
            want = [v / per for v in _bracket(vals)]
            got = (answers.get(word) or {}).get(base)
            if got is None or any(abs(g - w) > 0.006 / per for g, w in zip(got, want)):
                wrong.append(f"{word} {unit} ({food}): got {got}, want {want}")
    assert not wrong, "\n".join(wrong)


def test_every_price_is_a_low_and_high_range_in_a_known_unit():
    bad = []
    for word, row in (COSTS.get("prices") or {}).items():
        if not isinstance(row, dict) or not row:
            bad.append(f"{word}: {row!r} is not a mapping of unit to range")
            continue
        for unit, value in row.items():
            if unit == "confidence":
                if value not in ("low", "medium", "high"):
                    bad.append(f"{word}: confidence {value!r}")
                continue
            if unit == "weighs":
                # Grams for one of a unit; it needs a kilo's price, or that
                # unit's own, to turn into the other.
                if not isinstance(value, dict) or not all(
                        isinstance(g, (int, float)) and g > 0 for g in value.values()):
                    bad.append(f"{word}: weighs {value!r} is not {{unit: grams}}")
                elif "kg" not in row and not set(value) & set(row):
                    bad.append(f"{word}: weighs {value!r} has no price to work from")
                continue
            if unit not in BASES and unit not in COSTS["units"] and unit not in ("head", "cm"):
                bad.append(f"{word}: unit {unit!r} is neither a base nor a declared unit")
            if isinstance(value, str):
                if not (RESEARCH.get(value) or {}).get(unit):
                    bad.append(f"{word}: {unit} names {value!r}, which "
                               f"price_research.yml has no {unit} prices for")
                continue
            if (not isinstance(value, list) or len(value) != 2
                    or not all(isinstance(v, (int, float)) for v in value)
                    or not 0 <= value[0] <= value[1]):
                bad.append(f"{word}: {unit} {value!r} is not [low, high] with low <= high")
    assert not bad, "_data/food/costs.yml:\n  " + "\n  ".join(bad)


def test_every_unit_names_a_family_and_a_positive_factor():
    bad = []
    for unit, spec in COSTS["units"].items():
        family, factor = (spec + [None, None])[:2] if isinstance(spec, list) else (None, None)
        if family not in FAMILIES:
            bad.append(f"{unit!r}: family {family!r} is not one of {sorted(FAMILIES)}")
        elif family != "free" and not (isinstance(factor, (int, float)) and factor > 0):
            bad.append(f"{unit!r}: factor {factor!r} must be a positive number")
    assert not bad, "_data/food/costs.yml `units:`:\n  " + "\n  ".join(bad)


def test_no_keyword_is_both_free_and_priced_or_written_twice():
    """Two rows for one folded keyword leave the price to sort order."""
    seen, dupes = {}, []
    for word in list(COSTS.get("free") or []) + list((COSTS.get("prices") or {}).keys()):
        key = _fold(word)
        if key in seen:
            dupes.append(f"{word!r} and {seen[key]!r}")
        seen[key] = word
    assert not dupes, "keywords written twice in _data/food/costs.yml: " + ", ".join(dupes)


def _ask(names):
    if shutil.which("ruby") is None:
        if os.environ.get("CI"):
            pytest.fail("No ruby in CI, so _plugins/food_costs.rb cannot be asked "
                        "anything, and skipping would report the matcher green.")
        pytest.skip("no ruby on this machine; the cost matcher is Ruby")
    result = subprocess.run(["ruby", "scripts/food_costs.rb", *names],
                            cwd=ROOT, capture_output=True, text=True, timeout=120)
    assert result.returncode == 0, result.stdout[-2000:] + result.stderr[-2000:]
    return json.loads(result.stdout)


# The name, and the base unit its rate must carry (None: no rate at all).
MATCHES = {
    "plain flour": "g",
    "unsalted butter": "g",
    "double cream": "ml",
    "eggs": "each",
    "garlic cloves": "each",
    # The longer keyword wins: each of these would otherwise be priced as the
    # shorter word inside it.
    "chicken stock": "ml",
    "butter beans": "g",
    "peanut butter": "g",
    "white wine vinegar": "ml",
    "coconut milk": "ml",
    "sugar snap peas": "g",
    # Seasoning, and zest off a fruit bought anyway, are free.
    "salt and black pepper": "free",
    "sea salt flakes": "free",
    "lemon zest": "free",
    # Whole words: `salt` is not inside `unsalted`.
    "salted butter": "g",
    # A keyword matches its plural, so costs.yml writes rows singular; a
    # plural row that prices differently still wins (`peppers` is not free).
    "cucumbers": "each",
    "cherries": "g",
    "bay leaves": "each",
    "red peppers": "each",
    # `weighs` turns a kilo's price into one of a thing, and the other way.
    "pak choi": "each",
    "fennel": "g",
    # Another recipe, linked, is never priced by a word in its title: the page
    # prices it from that recipe.
    "[grandma's lemon curd](../grandmas-lemon-curd/)": None,
    "kohlrabi": None,
}


def test_the_matcher_prices_each_name_by_its_longest_keyword():
    answers = _ask(list(MATCHES))
    wrong = []
    for name, base in MATCHES.items():
        rate = answers[name]
        if base is None:
            if rate is not None:
                wrong.append(f"{name!r} was priced {rate!r}; it should have no rate")
        elif rate is None or base not in rate:
            wrong.append(f"{name!r} got {rate!r}; expected a {base!r} rate")
    assert not wrong, "\n".join(wrong)


# A name a modifier would claim, and the product it is priced as: beetroot-
# cured salmon is salmon, not beetroot; bread flour is flour, not bread.
PRICED_AS = {
    "beetroot-cured salmon": "smoked salmon",
    "strong white bread flour": "strong flour",
    "duck eggs": "eggs",
    "orange curd": "lemon curd",
    "pomegranate molasses": "date molasses",
    "ginger jam": "jam",
    "tarragon vinegar": "white wine vinegar",
    "ginger nuts": "digestive biscuits",
    "sugar snap peas": "sugar snap peas",
}


def test_a_name_is_priced_as_the_thing_bought_not_its_modifier():
    answers = _ask(sorted(set(PRICED_AS) | set(PRICED_AS.values())))
    wrong = [f"{name!r} got {answers[name]!r}, not {as_!r}'s {answers[as_]!r}"
             for name, as_ in PRICED_AS.items() if answers[name] != answers[as_] or answers[as_] is None]
    assert not wrong, "\n".join(wrong)


def test_a_weight_turns_one_price_into_the_other():
    answers = _ask(["cucumber", "pak choi"])
    cucumber, pak_choi = answers["cucumber"], answers["pak choi"]
    grams = {word: COSTS["prices"][word]["weighs"]["each"] for word in answers}
    for got, per_gram, weight in (
            (cucumber["each"], cucumber["g"], grams["cucumber"]),
            (pak_choi["each"], pak_choi["g"], grams["pak choi"])):
        assert got == pytest.approx([g * weight for g in per_gram], abs=0.001)


LINKED = '''
module Jekyll
  class Generator; def self.safe(*); end; def self.priority(*); end; end
  def self.logger; @logger ||= Class.new { def info(*); end }.new; end
end
require "json"
require "./_plugins/food_shopping.rb"
require "./_plugins/food_costs.rb"
Doc = Struct.new(:basename_without_ext, :url, :data)
row = ->(name, link = nil) { { "amount" => "1 lot", "name" => name }.merge(link ? { "link" => link } : {}) }
docs = [
  Doc.new("pie", "/pie/", { "title" => "Pie", "shopping" => [row["a crust", "crust"], row["kohlrabi sauce"]] }),
  Doc.new("crust", "/crust/", { "title" => "Crust", "made" => { "kind" => "count" }, "shopping" => [row["butter"], row["kohlrabi sauce"]] }),
  Doc.new("sauce", "/sauce/", { "title" => "Kohlrabi sauce", "shopping" => [row["Kohlrabi sauce"], row["a pie", "pie"]] }),
  Doc.new("butter", "/butter/", { "title" => "Butter", "shopping" => [] })
]
key = HelenTriages::FoodShopping::COLLECTIONS.first
site = Struct.new(:data, :collections).new(
  { "food" => { "costs" => { "prices" => { "butter" => { "kg" => [8, 10] } } } } },
  { key => Struct.new(:docs).new(docs) })
HelenTriages::FoodCostsGenerator.new.generate(site)
puts JSON.generate(docs.to_h { |d|
  [d.basename_without_ext, { "from" => d.data["shopping"].map { |r| r["from"] }, "behind" => d.data["cost_recipes"].keys }] })
'''


def test_a_line_that_names_a_recipe_carries_it_and_everything_it_needs():
    """By its link, or by a name that is exactly a recipe's title and has no
    shop price (`butter` has one). Two recipes naming each other end."""
    if shutil.which("ruby") is None and not os.environ.get("CI"):
        pytest.skip("no ruby on this machine; the plugin is Ruby")
    result = subprocess.run(["ruby", "-e", LINKED], cwd=ROOT, capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr[-2000:]
    got = json.loads(result.stdout)
    assert got["pie"]["from"] == ["/crust/", "/sauce/"]
    assert got["crust"]["from"] == [None, "/sauce/"]
    assert got["sauce"]["from"] == [None, "/pie/"], "a recipe never prices itself"
    assert set(got["pie"]["behind"]) == {"/crust/", "/sauce/", "/pie/"}


def test_prices_reach_the_page_only_behind_show_costs():
    """A production build must carry no rate and no unit table (DECISIONS
    §8.2): `site.show_costs` is declared in _config_local.yml alone."""
    prod = yaml.safe_load((ROOT / "_config.yml").read_text(encoding="utf-8"))
    assert not prod.get("show_costs"), "_config.yml must not set show_costs"
    # The recipe data both food pages carry, from one include.
    data = (ROOT / "_includes" / "food" / "recipe-data.html").read_text(encoding="utf-8")
    assert '{% if site.show_costs and ing.rate %},"r":' in data, (
        "_includes/food/recipe-data.html emits a rate without the show_costs gate")
    assert '{% if site.show_costs and ing.from %},"l":' in data, (
        "_includes/food/recipe-data.html emits a priced recipe without the show_costs gate")
    _assert_gated(data, 'id="food-cost-units"', "_includes/food/recipe-data.html")
    for name in ("index.html", "shortlists.html"):
        page = (ROOT / "food" / name).read_text(encoding="utf-8")
        assert "ing.rate" not in page and 'id="food-cost-units"' not in page, (
            f"food/{name} emits costs itself: they belong behind the gate in "
            "_includes/food/recipe-data.html")

    # The recipe page's cost line: the footer, its data and its script.
    layout = (ROOT / "_layouts" / "recipe.html").read_text(encoding="utf-8")
    for marker in ('class="recipe-footer"', 'id="recipe-cost-data"', "/assets/js/recipe-cost.js"):
        _assert_gated(layout, marker, "_layouts/recipe.html")


def test_the_cost_line_sits_above_a_recipes_body_text():
    """Helen, of the ganache: "I think it should sit below NOTES as everything
    else. Please do this every time a recipe page has body content." The one
    captured block is printed before the body where there is body text, and
    after GOES WITH only where there is none; a body that is only whitespace
    is none."""
    layout = (ROOT / "_layouts" / "recipe.html").read_text(encoding="utf-8")
    body = layout.index('<div class="recipe-body-content">')
    before_body = layout.rindex("{{ _cost_block }}", 0, body)
    assert "{% if _has_body %}" in layout[before_body - 40:before_body], (
        "the cost line is not printed straight before a recipe's body text")
    assert "{% assign _body = content | strip %}" in layout, (
        "the body test does not strip whitespace, so every recipe counts as having body text")
    goes_with = layout.index("Goes with&hellip;")
    after = layout.index("{% unless _has_body %}{{ _cost_block }}{% endunless %}")
    assert after > goes_with, "without body text, the cost line is not after GOES WITH"
    assert layout.count("{{ _cost_block }}") == 2, "the cost line is printed other than twice"


def _assert_gated(text: str, marker: str, where: str) -> None:
    """`marker` sits inside an open `{% if site.show_costs ... %}` block."""
    at = text.index(marker)
    opened = max(text.rfind("{% if site.show_costs %}", 0, at),
                 text.rfind("{% if site.show_costs and", 0, at))
    assert opened > text.rfind("{% endif %}", 0, at), (
        f"{where}: {marker} is emitted outside a show_costs block, so a "
        "production build would carry it")
