"""The shopping list's data — GitHub issues #801 and #815.

`_data/food/aisles.yml` says where an ingredient is found in a shop. How much
a recipe makes is in the RECIPE: a number opening `serves:`, or a count
opening `makes:`. `_plugins/food_shopping.rb` reads both.

These check the files: every recipe gives a scaler a number, the aisles are
well-formed and no keyword is claimed twice. They do not check the aisle matching, which is Ruby and runs
inside Jekyll: tests/test_rendered_pages.py does, against the real build. A
second matcher written in Python to test here would pass while the site was
wrong.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

pytestmark = pytest.mark.food

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "_data" / "food"

AISLES = yaml.safe_load((DATA / "aisles.yml").read_text(encoding="utf-8"))

# Drafts are gitignored and absent in CI and in a fresh worktree, so the two
# published collections are what every machine can check. The draft half runs
# only where they have been cloned.
PUBLISHED_DIRS = ("_food_recipes", "_food_magic_bag")
ALL_DIRS = PUBLISHED_DIRS + ("_food_drafts",)

# `serves:` counts as stated when it OPENS with a number -- the plugin's own
# rule, restated here because it cannot be imported from Ruby.
# `_plugins/food_shopping.rb`'s LEADING_NUMBER is the original.
LEADING_NUMBER = re.compile(r"^\s*(\d+)")


def recipe_paths(dirs=ALL_DIRS):
    for folder in dirs:
        yield from sorted((ROOT / folder).glob("*.md"))


def published_paths(folder):
    """One published collection's files, never an empty pass.

    The magic bag may legitimately hold nothing, and git keeps no empty
    directory, so an empty magic bag skips; an empty `_food_recipes/` is a
    broken glob and fails.
    """
    paths = list(recipe_paths([folder]))
    if not paths:
        if folder == "_food_magic_bag":
            pytest.skip("_food_magic_bag/ has no entries yet; this runs on the first one.")
        pytest.fail(f"{folder}/ yielded no recipe files, so this would check nothing.")
    return paths


def front_matter(path: Path) -> dict:
    try:
        return yaml.safe_load(path.read_text(encoding="utf-8").split("---", 2)[1]) or {}
    except (IndexError, yaml.YAMLError):
        return {}


def states_people(fm: dict) -> bool:
    """Does `serves:` open with a number? `makes:` never counts people."""
    return bool(fm.get("serves") and LEADING_NUMBER.match(str(fm["serves"])))


def unscalable(paths, allow_qq=False) -> list[str]:
    """Recipes neither scaler can count: no number opening `serves:` and no
    `makes:` that `_plugins/food_yield.rb` reads.

    The recipe page counts the thing made and the shopping list counts batches
    (#1286, #1297); `serves:` counts portions. The reader is asked, never
    copied, through `scripts/food_yield.rb`, as `tests/test_food_yield.py`
    does. `allow_qq` lets a draft whose yield is still Helen's `QQ` through:
    it has no scaler until she answers it (DECISIONS §4).
    """
    lacking = []
    for path in paths:
        fm = front_matter(path)
        if not fm or states_people(fm):
            continue
        if allow_qq and str(fm.get("serves", fm.get("makes"))).strip() == "QQ":
            continue
        lacking.append((path, fm))

    makes = sorted({str(fm["makes"]) for _, fm in lacking if fm.get("makes")})
    read = {}
    if makes:
        if shutil.which("ruby") is None:
            if os.environ.get("CI"):
                pytest.fail("No ruby in CI, so no `makes:` line can be read and "
                            "every one would be reported as unscalable.")
            pytest.skip("no ruby on this machine; the yield reader is Ruby")
        result = subprocess.run(
            ["ruby", "scripts/food_yield.rb", *makes],
            cwd=ROOT, capture_output=True, text=True, timeout=120,
        )
        assert result.returncode == 0, (
            "scripts/food_yield.rb failed:\n" + result.stdout[-2000:] + result.stderr[-2000:]
        )
        read = json.loads(result.stdout)

    return [f"{path.name}  serves={fm.get('serves')!r} makes={fm.get('makes')!r}"
            for path, fm in lacking if not read.get(str(fm.get("makes")))]


# --- how many people ----------------------------------------------------------

@pytest.mark.parametrize("folder", PUBLISHED_DIRS)
def test_every_published_recipe_states_how_many_it_feeds(folder):
    """Every recipe gives a scaler something to count (#815, #1286).

    `serves:` opens with a number, or `makes:` opens with a count of something
    named ("16 slices", "1 batch", "about 300 ml"). `makes:` is never read as
    people however numeric it looks: 950 ml is not 950 portions.
    """
    missing = unscalable(published_paths(folder))
    assert not missing, (
        "these recipes give neither scaler a number. Open `serves:` with a "
        "number, or `makes:` with a count of a named thing (\"16 slices\", "
        "\"1 batch — <your words>\"):\n  " + "\n  ".join(missing)
    )


def test_every_draft_states_how_many_it_feeds():
    """The same rule on drafts, which Helen browses locally, except that a
    yield still saying `QQ` passes: it is her question, not a fault.

    Skipped where the private repo is not cloned (CI, a fresh worktree).
    """
    folder = ROOT / "_food_drafts"
    if not folder.is_dir():
        pytest.skip("_food_drafts/ is not cloned here, so there is no draft to "
                    "check: sh scripts/git-clone-agent.sh "
                    "helen-triages-food-private _food_drafts")

    missing = unscalable(recipe_paths(["_food_drafts"]), allow_qq=True)
    assert not missing, (
        "these drafts give neither scaler a number:\n  " + "\n  ".join(missing)
    )


def test_the_deleted_servings_file_stays_deleted():
    """How much a recipe makes has one home, its own `serves:`/`makes:` (#815).

    A `_data/food/servings.yml` would be a second home for the figure, which
    is how the page and the file come to disagree about how many a recipe
    feeds.
    """
    assert not (DATA / "servings.yml").exists(), (
        "_data/food/servings.yml is back. A recipe's own `serves:` or `makes:` "
        "is the single source; see this module's docstring."
    )


# --- the aisles ---------------------------------------------------------------

def test_the_aisle_order_is_a_list_of_keys_and_labels():
    order = AISLES["order"]
    assert order, "_data/food/aisles.yml has no `order`, so the list has no headings."
    for aisle in order:
        assert set(aisle) == {"key", "label"}, (
            f"aisle {aisle!r} should have exactly `key` and `label`. The key is "
            "what _plugins/food_shopping.rb stamps on an ingredient; the label "
            "is what the page prints."
        )
        assert aisle["key"] == aisle["key"].lower()


def test_other_is_last_and_exists():
    """`other` is where an unmatched ingredient lands, so it has to be there.

    Last, because food-shopping-list.js sends an aisle it does not recognise
    to the final entry, so no ingredient silently vanishes from a list.
    """
    keys = [a["key"] for a in AISLES["order"]]
    assert keys[-1] == "other", (
        f"`other` must be the last aisle; the order ends {keys[-3:]}."
    )


def test_every_keyword_aisle_is_a_declared_aisle():
    declared = {a["key"] for a in AISLES["order"]}
    for aisle in AISLES["keywords"]:
        assert aisle in declared, (
            f"`keywords` has a block for `{aisle}`, which is not in `order`. "
            "Nothing would ever be shown under it."
        )


def test_no_keyword_is_claimed_by_two_aisles():
    """One word, one shelf.

    The longest keyword wins and there is no tie-break, so one word under two
    aisles is decided by how the YAML loaded. `garlic cloves` in produce
    against `cloves` in spices is fine: different strings, different lengths.
    """
    seen: dict[str, str] = {}
    clashes = []
    for aisle, words in AISLES["keywords"].items():
        for word in words or []:
            if word in seen and seen[word] != aisle:
                clashes.append(f"{word!r} in both {seen[word]} and {aisle}")
            seen[word] = aisle
    assert not clashes, "keywords claimed by two aisles: " + "; ".join(clashes)


def test_keywords_are_lowercase_and_singular_spaced():
    """Matching folds the ingredient name to lowercase; a capital here never fires."""
    bad = []
    for aisle, words in AISLES["keywords"].items():
        for word in words or []:
            if word != word.lower():
                bad.append(f"{word!r} ({aisle}) is not lowercase")
            if word != " ".join(word.split()):
                bad.append(f"{word!r} ({aisle}) has stray whitespace")
    assert not bad, "; ".join(bad)


def test_never_is_matched_on_the_whole_name_and_stays_short():
    """`never` drops an ingredient outright, so it is the one list that must not grow.

    It is matched on the whole folded name, not as a keyword, which keeps
    "water mixed with 3 tsp cornstarch" on the list while plain "water" stays
    off. Anything added disappears from every shopping list with no line to
    say so, so this asserts the contents and not the shape.
    """
    assert sorted(AISLES["never"]) == ["cold water", "ice", "water"], (
        "the `never` list has changed. Everything on it vanishes from every "
        "shopping list silently; adding to it is Helen's call, not a tidy-up."
    )


def test_shopping_rows_name_each_food_once():
    """_data/food/shopping_rows.yml: a name joins one row, and no row's own name joins another."""
    declared = yaml.safe_load((ROOT / "_data/food/shopping_rows.yml").read_text(encoding="utf-8"))
    names = [n for kinds in declared.values() for listed in kinds.values() for n in listed]
    twice = sorted({n for n in names if names.count(n) > 1} | (set(names) & set(declared)))
    assert not twice, f"named under more than one row: {twice}"
    untidy = [n for n in [*names, *declared] if n != " ".join(n.lower().split())]
    assert not untidy, f"matched lowercase, so never found: {untidy}"


# --- one bird's weight, for the calculator link --------------------------------

def test_a_range_passes_its_lower_weight_to_the_calculator():
    """`_plugins/food_weight.rb` (#1599): the low end, and only of one weighed thing."""
    cases = {
        "1 (about 5–5.5 kg)": "5", "1 (about 3.5–4.5 kg)": "3.5",
        "1 (about 2 kg)": "2", "1 (6 kg)": "6",
        "1.2 kg": None, "1 x 800 g": None, "4": None, "2 (about 3 kg)": None,
        "1 (about 400 g)": None, "": None,
    }
    if shutil.which("ruby") is None:
        if os.environ.get("CI"):
            pytest.fail("No ruby in CI, so the weight reader is untested.")
        pytest.skip("no ruby on this machine; the weight reader is Ruby")
    script = ("require 'json'; require './_plugins/food_weight.rb'; "
              "puts JSON.generate(ARGV.map { |a| HelenTriages::FoodWeight.low_kg("
              "[{ 'items' => [{ 'amount' => a.dup.force_encoding('utf-8') }] }]) })")
    result = subprocess.run(["ruby", "-e", script, *cases], cwd=ROOT,
                            capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr[-2000:]
    assert dict(zip(cases, json.loads(result.stdout))) == cases
