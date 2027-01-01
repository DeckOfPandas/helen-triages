"""The star ingredients: `_data/food/stars.yml`, the rule that reads it, and every
recipe's `star_ingredients:` line. Run: pytest tests/test_stars.py

`scripts/derive_stars.py` writes the line and these tests hold it, so a group
is visible in the file and never stale against the vocabulary. DECISIONS §7.
"""
from __future__ import annotations

import sys

import pytest
import yaml

from conftest import ROOT, where

sys.path.insert(0, str(ROOT / "scripts"))
import derive_stars as deriver  # noqa: E402

pytestmark = pytest.mark.food

VOCAB = yaml.safe_load(deriver.VOCAB.read_text(encoding="utf-8"))
FIX = "Run `python3 scripts/derive_stars.py --write` (`--published` for a published recipe)."


def dish(title, *items, mains=None, **more):
    return {"title": title, "main_ingredients": mains or [items[0]],
            "ingredient_groups": [{"items": [{"item": i} for i in items]}], **more}


def sorted_into(title, *items, **more):
    return deriver.groups_for(dish(title, *items, **more))


def check_stars(recipe):
    """One recipe's line, for tests/test_drafts.py and the magic bag too."""
    stored = recipe.fm.get("star_ingredients")
    assert isinstance(stored, list), (
        f"{where(recipe)} has no `star_ingredients:` list. An empty one, `star_ingredients: []`, "
        f"says it belongs to no group. {FIX}")
    undeclared = [g for g in stored if g not in deriver.load().order]
    assert not undeclared, (
        f"{where(recipe)} names {undeclared}, not a group in _data/food/stars.yml.")
    wanted = deriver.groups_for(recipe.fm)
    assert stored == wanted, (
        f"{where(recipe)} says `star_ingredients: {stored}` and the rule gives {wanted}. {FIX} "
        f"Where the rule is wrong about this dish, set the list by hand and add "
        f"`star_by_hand: true`.")


def test_every_recipe_carries_its_star_ingredients(recipe):
    check_stars(recipe)


def test_an_ingredient_is_in_one_group_only():
    seen = {}
    for word, group, _ in deriver.load().terms:
        seen.setdefault(deriver.fold(word), []).append(group)
    twice = {w: g for w, g in seen.items() if len(g) > 1}
    assert not twice, f"in more than one place in stars.yml: {twice}"


def test_no_group_claims_an_ingredient_ruled_out_of_all_of_them():
    claimed = {w: [h.group for h in deriver.load().hits(w)] for w in VOCAB["no_group"]}
    assert not {w: g for w, g in claimed.items() if g}


@pytest.mark.parametrize("name", [
    "red peppers", "black pepper", "aubergines", "celery", "avocado", "artichoke hearts",
    "globe artichokes", "spring onions", "garlic cloves", "banana shallots", "blood oranges",
    "chicken stock", "beef stock cubes", "fish sauce", "oyster sauce", "duck fat", "goose fat",
    "tomato purée", "fennel seeds", "horseradish", "pumpkin seeds", "beef bones",
    "roast cockerel carcass", "egg yolks", "peanuts", "plum jam", "peppercorns",
])
def test_words_that_must_not_match(name):
    assert deriver.load().hits(name) == [], f"{name!r} is in no group"


@pytest.mark.parametrize("name, group", [
    ("radishes", "roots and squash"), ("mooli", "roots and squash"),
    ("salsify", "roots and squash"), ("celeriac", "roots and squash"),
    ("Jerusalem artichokes", "roots and squash"), ("butternut squash", "roots and squash"),
    ("scalloped potatoes", "roots and squash"), ("anchovies", "oily fish"),
    ("green beans", "greens"), ("runner beans", "greens"), ("broad beans", "greens"),
    ("edamame", "greens"), ("samphire", "greens"), ("butter beans", "pulses"),
    ("cauliflower steaks", "greens"), ("cabbage steaks", "greens"), ("venison steaks", "game"),
    ("sirloin steak", "beef"), ("lamb rump", "lamb"), ("mutton leg", "lamb"),
    ("whole goose", "poultry"), ("gammon", "pork"), ("clementines", "fruit"),
    ("oyster mushrooms", "mushrooms"), ("sweet potatoes", "roots and squash"),
])
def test_each_ingredient_is_sorted_where_helen_put_it(name, group):
    assert {h.group for h in deriver.load().hits(name)} == {group}


@pytest.mark.parametrize("fm, groups", [
    # Two leads answer both buttons.
    (dish("Chicken and Prawn Pad Thai", "chicken thighs", "king prawns"), ["shellfish", "poultry"]),
    (dish("Kale with Chana", "kale", "chickpeas"), ["greens", "pulses"]),
    # The first main ingredient counts when the title is silent.
    (dish("Toad in the Hole", "sausages", "eggs"), ["pork"]),
    # Fruit and cured pork give way, but never to a group with no button.
    (dish("Brussels Sprouts with Pancetta", "Brussels sprouts", "pancetta"), ["greens"]),
    (dish("Pork Belly with Pears", "pork belly", "pears"), ["pork"]),
    (dish("Tomato, Peach and Burrata Salad", "peaches", "cherry tomatoes"), ["summer veg", "fruit"]),
    (dish("Ham and Sweetcorn Muffins", "ham", "sweetcorn"), ["summer veg", "pork"]),
    # Eggs, and dried fruit, only where the title says so.
    (dish("Vanilla Sponge", "eggs", "plain flour"), []),
    (dish("Kale Frittata", "eggs", "kale"), ["greens", "eggs"]),
    (dish("Fried Duck Egg and Chips", "potatoes", "duck eggs"), ["roots and squash", "eggs"]),
    (dish("Sticky Toffee Pudding", "dates", "butter"), []),
    (dish("Sticky Date Cake", "dates", "butter"), ["fruit"]),
    # A title word the recipe does not buy.
    (dish("Roast Carrots with Honey and Fennel", "carrots", "fennel seeds"), ["roots and squash"]),
    (dish("Oyster Beef", "sirloin steak", "oyster sauce"), ["beef"]),
    # A bare bean or fish is the kind it buys.
    (dish("Bean Soup", "onion", "cannellini beans"), ["pulses"]),
    (dish("Turkey and Bean Stir-Fry", "turkey mince", "green beans"), ["greens", "poultry"]),
    (dish("Fish Pie", "potatoes", "cod"), ["roots and squash", "white fish"]),
    # A stock is in no group.
    (dish("Cockerel Stock", "roast cockerel carcass", "celery"), []),
    (dish("Beef Stock", "beef bones", "onions"), []),
])
def test_the_rule(fm, groups):
    assert deriver.groups_for(fm) == groups


def test_a_list_set_by_hand_replaces_the_derived_one():
    chosen = dish("Chocolate Avocado Mousse", "banana", star_ingredients=[], star_by_hand=True)
    assert deriver.groups_for(chosen) == []
    assert deriver.groups_for({**chosen, "star_by_hand": False}) == ["fruit"]


def test_summer_veg_is_sorted_and_has_no_button():
    stars = deriver.load()
    assert set(stars.order) - set(stars.buttons) == {"summer veg"}


@pytest.mark.parametrize("before, after", [
    ('main_ingredients: ["cod"]\nstar_ingredient: "white fish"\ntags: []\n',
     'main_ingredients: ["cod"]\nstar_ingredients: ["white fish"]\ntags: []\n'),
    ('main_ingredients: ["cod"]\ntags: []\n',
     'main_ingredients: ["cod"]\nstar_ingredients: ["white fish"]\ntags: []\n'),
    ('main_ingredients: ["cod"]\nstar_ingredients: []\nstar_ingredient: "beef"\ntags: []\n',
     'main_ingredients: ["cod"]\nstar_ingredients: ["white fish"]\ntags: []\n'),
])
def test_writing_touches_one_line(before, after):
    wrap = '---\ntitle: "Cod"\n{}---\nstar_ingredients: body text stays\n'.format
    once = deriver.rewrite(wrap(before), ["white fish"])
    assert once == wrap(after)
    assert deriver.rewrite(once, ["white fish"]) == once
