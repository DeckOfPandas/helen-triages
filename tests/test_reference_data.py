"""The reference data layer's invariants: _data/food/internal_temperatures.yml,
_data/food/cooking_methods.yml and the recipes wired to them.
Run: sh scripts/pytest.sh tests/test_reference_data.py

Every temperature is a [min, max] pair, max null for "and up". The pages print
it and the charts draw it from the one pair, so there is no second copy to
drift; what is held here is that the figures agree with each other.
"""
import html
import pathlib
import re

import yaml

import pytest


OFFICIAL_KINDS = {"all", "rolled", "us_fish", "none"}
ALLOWED_CARRYOVER_SLIP = 2


def _walk(node, path=()):
    """Every dict in the tree, with its dotted path."""
    if isinstance(node, dict):
        yield path, node
        for key, value in node.items():
            yield from _walk(value, path + (key,))


def _is_pair(value):
    return (isinstance(value, list) and len(value) == 2
            and isinstance(value[0], (int, float))
            and (value[1] is None or isinstance(value[1], (int, float))))


def _pairs(node, path=()):
    """Every [min, max] pair in the tree, with its dotted path."""
    if _is_pair(node):
        yield path, node
    elif isinstance(node, dict):
        for key, value in node.items():
            yield from _pairs(value, path + (key,))


def _figure_nodes(data):
    """Every node a chart draws: one with rests_to, tender or best."""
    for path, node in _walk(data):
        if path and path[0] in ("cookings", "official_line"):
            continue
        # `confidence` maps reuse the figure keys for words.
        if "confidence" in path or "juicier_option" in path:
            continue
        if any(isinstance(node.get(k), (list, dict)) for k in ("rests_to", "tender", "best")):
            yield path, node


def _spectra(data):
    """Every node whose rests_to is a map of doneness levels."""
    for path, node in _figure_nodes(data):
        if isinstance(node.get("rests_to"), dict):
            yield path, node


def resolve_ref(data, ref):
    """A ref is a dot-path to a node, optionally ending in a way of cooking.
    Returns (node, cooking) or (None, None). The pages and cook-schedule.js
    resolve the same way."""
    node, cooking = data, None
    for key in ref.split("."):
        if not isinstance(node, dict):
            return None, None
        outs = node.get("out_at") or (node.get("breast") or {}).get("out_at") or {}
        if key in outs and key not in node:
            cooking = key
            continue
        node = node.get(key)
    if not isinstance(node, dict) or node is data:
        return None, None
    if not any(k in node for k in ("rests_to", "tender", "best", "breast", "thigh")):
        return None, None
    return node, cooking


def _axis_bounds():
    scss = (pathlib.Path(__file__).resolve().parent.parent
            / "_sass" / "food" / "_temperature-chart.scss")
    text = scss.read_text(encoding="utf-8")
    bounds = []
    for name in ("tc-min", "tc-max"):
        m = re.search(rf"^\${name}:\s*(-?\d+(?:\.\d+)?)\s*;", text, re.M)
        assert m, f"couldn't find ${name} in {scss.name}"
        bounds.append(float(m.group(1)))
    return bounds


def test_the_temperature_data_is_not_empty(internal_temperatures):
    """A floor, since every test below is "for every node…"."""
    assert len(list(_figure_nodes(internal_temperatures))) >= 20
    assert len(list(_spectra(internal_temperatures))) >= 8


def test_every_pair_is_a_pair_the_right_way_round(internal_temperatures):
    bad = []
    for path, node in _figure_nodes(internal_temperatures):
        for key in ("rests_to", "out_at", "tender", "best", "still_tough"):
            for sub, pair in _pairs(node.get(key), (key,)):
                if pair[1] is not None and pair[0] > pair[1]:
                    bad.append(f"{'.'.join(path + sub)}: {pair}")
    assert not bad, "backwards ranges:\n  " + "\n  ".join(bad)


def test_every_temperature_fits_on_the_chart_axis(internal_temperatures):
    """A figure off the axis draws its bar off the track, over the row's word.
    The bounds are read from the stylesheet. The lowest figure is lamb rack
    rare, 37°C, so the axis can start at 35. A `rest` is minutes, not a
    temperature."""
    lo, hi = _axis_bounds()
    outside = []
    for path, pair in _pairs(internal_temperatures):
        if "rest" in path:
            continue
        for value in pair:
            if value is not None and not (lo <= value <= hi):
                outside.append(f"{'.'.join(path)} = {value:g}°C")
    for path, node in _walk(internal_temperatures):
        if isinstance(node.get("at_least"), (int, float)) and not (lo <= node["at_least"] <= hi):
            outside.append(f"{'.'.join(path)}.at_least = {node['at_least']}")
    assert not outside, (f"off the {lo:g}–{hi:g}°C axis:\n  " + "\n  ".join(outside))


def test_doneness_levels_ascend(internal_temperatures):
    """Rare is cooler than medium is cooler than well done, in the order the
    file declares them, which is the order every page draws them."""
    wrong = []
    for path, node in _spectra(internal_temperatures):
        maps = {"rests_to": node["rests_to"]}
        maps.update({f"out_at.{c}": m for c, m in (node.get("out_at") or {}).items()})
        for name, levels in maps.items():
            lows = [pair[0] for pair in levels.values()]
            if lows != sorted(lows):
                wrong.append(f"{'.'.join(path)}.{name}: {levels}")
    assert not wrong, "levels out of order:\n  " + "\n  ".join(wrong)


def test_out_at_levels_are_the_rests_to_levels(internal_temperatures):
    """A way of cooking may stop short (a Wellington is never well done), but
    never names a level the node does not rest to, and never skips one."""
    wrong = []
    for path, node in _spectra(internal_temperatures):
        order = list(node["rests_to"])
        for cooking, levels in (node.get("out_at") or {}).items():
            if list(levels) != order[:len(levels)]:
                wrong.append(f"{'.'.join(path)}.out_at.{cooking}: {list(levels)} vs {order}")
    assert not wrong, "\n  ".join(wrong)


def test_carryover_agrees_with_out_at_and_rests_to(internal_temperatures):
    """rests_to, out_at and carryover are stored all three; out_at plus the
    carryover lands on rests_to within 2°C, read at the bottom of each range.
    A breast's figures are held the same way."""
    checked, wrong = 0, []
    nodes = list(_figure_nodes(internal_temperatures))
    nodes += [(p + ("breast",), n["breast"]) for p, n in _walk(internal_temperatures)
              if isinstance(n.get("breast"), dict)]
    for path, node in nodes:
        rests, outs, carry = node.get("rests_to"), node.get("out_at") or {}, node.get("carryover") or {}
        for cooking, rise in carry.items():
            assert cooking in outs, f"{'.'.join(path)}: carryover for {cooking}, no out_at"
            if _is_pair(rests):
                pairs = [(None, rests, outs[cooking])]
            else:
                pairs = [(lvl, rests[lvl], out) for lvl, out in outs[cooking].items()]
            for lvl, rest, out in pairs:
                checked += 1
                if abs((rest[0] - out[0]) - rise) > ALLOWED_CARRYOVER_SLIP:
                    wrong.append(f"{'.'.join(path)} {cooking} {lvl or ''}: out at {out}, "
                                 f"rests to {rest}, carryover {rise}")
    assert checked > 50, f"only {checked} figures checked"
    assert not wrong, "carryover disagrees:\n  " + "\n  ".join(wrong)


def test_nothing_rests_below_where_it_came_out(internal_temperatures):
    wrong = []
    for path, node in _figure_nodes(internal_temperatures):
        rests = node.get("rests_to")
        for cooking, out in (node.get("out_at") or {}).items():
            if _is_pair(out) and _is_pair(rests) and rests[0] < out[0]:
                wrong.append(f"{'.'.join(path)} {cooking}: out at {out}, rests to {rests}")
    assert not wrong, "\n  ".join(wrong)


def test_every_way_of_cooking_has_a_word_and_a_key(internal_temperatures):
    vocab = internal_temperatures["cookings"]
    unknown = []
    for path, node in _figure_nodes(internal_temperatures):
        for cooking in node.get("out_at") or {}:
            if cooking not in vocab:
                unknown.append(f"{'.'.join(path)}: {cooking}")
    assert not unknown, "\n  ".join(unknown)
    assert all(v.get("word") and v.get("key") for v in vocab.values())


# --- the official line ----------------------------------------------------------
# A specification, named explicitly: this decides which charts draw a line.
OFFICIAL = {
    "beef.joint": "rolled", "lamb.joint": "rolled", "venison.joint": "rolled",
    "pork.joint": "all", "poultry.whole": "all", "poultry.crown": "all",
    "poultry.duck_breast": "all", "poultry.whole_duck_or_goose": "all",
    "fish.salmon": "us_fish", "fish.white_fish": "us_fish", "fish.tuna": "us_fish",
    "steak": "none", "poultry.breast_held_65": "all",
}


def test_every_chart_node_names_its_official_line(internal_temperatures):
    bad = []
    for path, node in _walk(internal_temperatures):
        if "chart_anchor" in node and node.get("official") not in OFFICIAL_KINDS:
            bad.append(f"{'.'.join(path)}: official {node.get('official')!r}")
    assert not bad, "\n  ".join(bad)
    for ref, kind in OFFICIAL.items():
        node, _ = resolve_ref(internal_temperatures, ref)
        assert node is not None and node.get("official") == kind, (
            f"{ref} should draw the {kind!r} line")


def test_the_official_lines_say_what_the_advice_says(internal_temperatures):
    lines = internal_temperatures["official_line"]
    assert set(lines) == OFFICIAL_KINDS - {"none"}
    assert (lines["all"]["temp"], lines["all"]["shaded"]) == (70, True)
    assert (lines["rolled"]["temp"], lines["rolled"]["shaded"]) == (70, False)
    assert lines["us_fish"] == {**lines["us_fish"], "temp": 63, "label": "USDA 63°C", "shaded": True}


def test_no_page_calls_the_fish_line_FSA():
    """The UK gives no figure for fish: 63°C is American."""
    root = pathlib.Path(__file__).resolve().parent.parent
    hits = [str(p.relative_to(root)) for d in ("_data", "_includes", "_layouts", "food", "assets")
            for p in (root / d).rglob("*") if p.is_file() and p.suffix in (".yml", ".html", ".js")
            and "FSA/USDA" in p.read_text(encoding="utf-8", errors="ignore")]
    assert not hits, hits


# Every level under the line on purpose: tuna is served rare (DECISIONS §14).
ALL_UNDER_THE_LINE = {"fish.tuna"}


def test_a_shaded_line_on_a_spectrum_excludes_something(internal_temperatures):
    """Shading no level falls under is decoration, and implies a check that
    found nothing; shading every level falls under is a wrong figure, unless
    the node is named in ALL_UNDER_THE_LINE."""
    lines = internal_temperatures["official_line"]
    problems = []
    for path, node in _spectra(internal_temperatures):
        line = lines.get(node.get("official"))
        if not line or not line["shaded"]:
            continue
        tops = {lvl: pair[1] or pair[0] for lvl, pair in node["rests_to"].items()}
        if all(t >= line["temp"] for t in tops.values()):
            problems.append(f"{'.'.join(path)}: nothing rests under {line['temp']}")
        if all(t < line["temp"] for t in tops.values()) and ".".join(path) not in ALL_UNDER_THE_LINE:
            problems.append(f"{'.'.join(path)}: nothing clears {line['temp']}")
    assert not problems, "\n  ".join(problems)


def test_every_mark_shares_the_plots_coordinate_space():
    """Bars, the rests-to box, gridlines, the official line, its label and the
    axis ticks all measure from the same inset plot column (#1327): one °C
    figure, one place. Checked in the source, since a mismatch still builds."""
    scss = (pathlib.Path(__file__).resolve().parent.parent
            / "_sass" / "food" / "_temperature-chart.scss").read_text(encoding="utf-8")

    def block(selector):
        start = scss.index("\n" + selector + " {")
        return scss[start:scss.index("\n}", start)]

    problems = []
    if "var(--tc-l) minmax(0, 1fr) var(--tc-r)" not in block(".tc-lines"):
        problems.append(".tc-lines: the plot is no longer the middle column")
    if "grid-column: 2 / 3" not in block(".tc-rested"):
        problems.append(".tc-rested: not placed in the plot column")
    for sel in (".tc-official", ".tc-plot"):
        if "var(--tc-l)" not in block(sel):
            problems.append(f"{sel}: not measured from the plot's inset")
    if "tc-at(" not in block(".tc-threshold-label"):
        problems.append(".tc-threshold-label: not placed by tc-at()")
    axis = block(".tc-axis-scale")
    if "var(--tc-l)" not in axis or "var(--tc-r)" not in axis:
        problems.append(".tc-axis-scale: not inset like the plot")
    assert not problems, "\n  ".join(problems)


# --- cooking methods: the calculator's data layer ----------------------------
# _data/food/cooking_methods.yml. A mis-read rate looks plausible in the data
# file and schedules someone's dinner wrong.

import pytest as _pytest  # noqa: E402  (kept local to this appended section)

pytestmark = pytest.mark.food

SHAPES = {"rate", "total", "by_doneness", "relative", "disputed", "parts"}


@_pytest.fixture
def cooking_methods():
    import pathlib as _p
    import yaml as _yaml
    path = (_p.Path(__file__).resolve().parent.parent
            / "_data" / "food" / "cooking_methods.yml")
    if not path.exists():
        _pytest.skip("_data/food/cooking_methods.yml does not exist yet")
    return _yaml.safe_load(path.read_text(encoding="utf-8"))


def _all_methods(data):
    for protein, node in data.items():
        for method in node["methods"]:
            yield protein, method


def test_every_method_declares_a_known_shape(cooking_methods):
    """`shape` is what the calculator branches on, so an unknown one is a
    silent no-op: the method renders with no timing and nobody notices."""
    bad = [f"{p}/{m['id']}: {m.get('shape')!r}"
           for p, m in _all_methods(cooking_methods)
           if m.get("shape") not in SHAPES]
    assert not bad, "\n  ".join(bad)


def test_rate_methods_carry_a_usable_rate(cooking_methods):
    bad = []
    for protein, m in _all_methods(cooking_methods):
        if m["shape"] != "rate":
            continue
        if "rate_min" not in m or "rate_max" not in m:
            bad.append(f"{protein}/{m['id']}: shape is rate but has no rate")
        elif m["rate_min"] > m["rate_max"]:
            bad.append(f"{protein}/{m['id']}: rate_min > rate_max")
    assert not bad, "\n  ".join(bad)


def test_relative_methods_can_find_a_base(cooking_methods):
    """A `relative` row borrows another row's timing ("same as plain
    equivalent"). The calculator looks for the first `rate` row in the same
    group — if there isn't one, the row silently declines instead of
    borrowing, which looks identical to a genuine refusal and isn't one."""
    orphans = []
    for protein, m in _all_methods(cooking_methods):
        if m["shape"] != "relative":
            continue
        group = m.get("group")
        siblings = [s for s in cooking_methods[protein]["methods"]
                    if s.get("group") == group and s["shape"] == "rate"]
        if not siblings:
            orphans.append(f"{protein}/{m['id']} (group {group!r})")
    assert not orphans, (
        "these rows are defined against a base that doesn't exist in their "
        "group:\n  " + "\n  ".join(orphans)
    )


def test_a_crown_recipe_never_links_to_the_whole_bird(cooking_methods):
    """A crown at a whole bird's rate is hours out (#1632), so a recipe that
    makes a crown names a crown's entry on the methods page."""
    crowns, wrong = 0, []
    for path, fm in _published_recipes():
        entry = fm.get("cooking_methods")
        if not entry or "crown" not in f"{fm.get('title')} {fm.get('makes')}".lower():
            continue
        crowns += 1
        if not entry.endswith("_crown") or entry not in cooking_methods:
            wrong.append(f"{path.name}: cooking_methods: {entry}")
    assert crowns, "no crown recipe names a methods entry: this test checked nothing"
    assert not wrong, "\n  ".join(wrong)


def test_every_method_names_its_temperature(cooking_methods, internal_temperatures):
    """Every row carries `temp_ref`, null only for a fork test, or a map of
    parts cooked apart ({breast: ref, leg: ref}). A ref that does not resolve
    shows nothing rather than erroring, in Liquid and in JS, so the row's lead
    line just disappears. A node drawn per way of cooking needs the way named,
    or the row has no out-at to show."""
    bad, nulls = [], 0
    for protein, m in _all_methods(cooking_methods):
        where = f"{protein}/{m['id']}"
        if "temp_ref" not in m:
            bad.append(f"{where}: no temp_ref")
            continue
        if m["temp_ref"] is None:
            nulls += 1
            continue
        refs = m["temp_ref"]
        refs = refs.items() if isinstance(refs, dict) else [("", refs)]
        for part, ref in refs:
            node, cooking = resolve_ref(internal_temperatures, ref or "")
            if node is None:
                bad.append(f"{where}: temp_ref {part or ''}{' ' if part else ''}{ref!r} doesn't resolve")
            elif (node.get("out_at") or node.get("breast")) and cooking is None:
                bad.append(f"{where}: {ref!r} names no way of cooking")
    assert not bad, "\n  ".join(bad)
    assert nulls <= 5, f"{nulls} rows say 'until fork-tender'; most should have a figure"


def test_a_hot_start_is_counted_in_the_total(cooking_methods):
    """A row that sears or blasts first, then times the rest per kg, must add
    the first stage in flat_add: leaving it out made a 2.4 kg seared beef
    joint 1h20m instead of about 1h40m."""
    import re as _re
    missed = []
    for protein, m in _all_methods(cooking_methods):
        if m["shape"] not in ("rate", "by_doneness"):
            continue
        oven = m.get("oven")
        if not isinstance(oven, list) or len(oven) < 2:
            continue
        first = _re.search(r"for (?:the first )?(\d+)(?:[–-](\d+))? min", oven[0])
        if not first or "for the rest" not in " ".join(oven[1:]):
            continue
        stated_whole = any(w in m.get("timing", "") for w in ("including", "total"))
        levels = list((m.get("by_doneness") or {}).values()) or [m]
        for level in levels:
            if level.get("flat_add", 0) < int(first.group(1)) and not stated_whole:
                missed.append(f"{protein}/{m['id']}: {oven[0]!r} but flat_add "
                              f"{level.get('flat_add', 0)}")
    assert not missed, "\n  ".join(missed)


def test_then_minutes_and_check_from_are_sane(cooking_methods):
    """then_min/then_max come after the main cook and go in the total only;
    check_from overrides "start checking at". Both must read as minutes."""
    bad = []
    for protein, m in _all_methods(cooking_methods):
        where = f"{protein}/{m['id']}"
        lo, hi = m.get("then_min"), m.get("then_max")
        if (lo is None) != (hi is None) or (lo is not None and not 0 < lo <= hi <= 180):
            bad.append(f"{where}: then_min {lo!r}, then_max {hi!r}")
        for key in ("check_from", "check_from_per_kg"):
            v = m.get(key)
            if v is not None and not (isinstance(v, (int, float)) and 0 < v < 600):
                bad.append(f"{where}: {key} {v!r}")
    assert not bad, "\n  ".join(bad)


def test_rate_rows_lead_their_group(cooking_methods):
    """A `relative` row borrows the first `rate` row in its group, so the
    cured ham group starts with roast_only_plain."""
    rows = cooking_methods["ham"]["methods"]
    group = next(m["group"] for m in rows if m["id"] == "roast_only_plain")
    first = [m["id"] for m in rows if m.get("group") == group]
    assert first[0] == "roast_only_plain", first


def test_worked_examples_agree_with_their_own_formulas(cooking_methods):
    """Some notes carry a worked example ("For 2.5 kg: ~2 hrs"). Where one
    exists it is a free, independent check on the parsed rate — the prose and
    the numbers were written by different hands at different times, so
    agreement is real evidence rather than a tautology."""
    import re as _re
    wrong = []
    for protein, m in _all_methods(cooking_methods):
        if m["shape"] != "rate":
            continue
        note = m.get("notes") or ""
        ex = _re.search(r"For\s+([\d.]+)\s*kg:\s*~?\s*([\d.]+)\s*(hrs?|min)", note)
        if not ex:
            continue
        kg = float(ex.group(1))
        want = float(ex.group(2)) * (60 if ex.group(3).startswith("hr") else 1)
        lo = m["rate_min"] * kg + m.get("flat_add", 0)
        hi = m["rate_max"] * kg + m.get("flat_add_max", m.get("flat_add", 0))
        if not (lo - 1 <= want <= hi + 1):
            wrong.append(
                f"{protein}/{m['id']}: note says {want:g} min for {kg} kg, "
                f"formula gives {lo:g}–{hi:g}"
            )
    assert not wrong, "\n  ".join(wrong)


def test_no_method_produces_an_absurd_time(cooking_methods):
    """A misparsed rate is most likely to show up as a wild number, not a
    slightly wrong one — hours read as minutes, or a weight range captured as a
    rate. Anything over 24 hours for a mid-range weight is a parser bug, not a
    recipe."""
    absurd = []
    for protein, m in _all_methods(cooking_methods):
        if m["shape"] != "rate":
            continue
        kg = min(max(m.get("weight_min", 2), 2), 6)
        hi = m["rate_max"] * kg + m.get("flat_add_max", m.get("flat_add", 0))
        if hi > 24 * 60:
            absurd.append(
                f"{protein}/{m['id']}: {hi / 60:.1f} hrs for {kg} kg "
                f"(from {m['timing']!r})"
            )
    assert not absurd, "\n  ".join(absurd)


def test_every_oven_temperature_says_fan(cooking_methods):
    """Every oven figure in the methods data says "fan" and none names a
    conventional temperature (MANUAL §5).

    A bare figure cannot be acted on without guessing which oven it means, a
    20°C guess either way.
    """
    import re as _re
    problems = []
    for protein, m in _all_methods(cooking_methods):
        oven = m.get("oven")
        if not oven:
            continue
        # `oven` is a string or a list of stage lines ("220°C fan for 20 min",
        # "180°C fan for the rest"); joined so the checks read either.
        if isinstance(oven, list):
            oven = "; ".join(oven)
        if "conventional" in oven.lower():
            problems.append(f"{protein}/{m['id']}: still names a conventional "
                            f"temperature — {oven!r}")
        for figure in _re.findall(r"\d+(?:\s*[–-]\s*\d+)?\s*°C(?!\s*fan)", oven):
            problems.append(f"{protein}/{m['id']}: {figure!r} doesn't say fan "
                            f"— {oven!r}")
    assert not problems, "\n  ".join(problems)


def test_oven_basis_is_recorded(cooking_methods):
    """Every row with an oven temperature records `oven_basis`: whether the
    fan figure was stated by the source or inferred. An inferred figure with
    no record of it quietly becomes fact."""
    missing = [f"{p}/{m['id']}" for p, m in _all_methods(cooking_methods)
               if m.get("oven") and m.get("oven_basis") not in {"stated", "inferred"}]
    assert not missing, (
        "these rows carry an oven temperature with no basis recorded:\n  "
        + "\n  ".join(missing)
    )


# --- the notes themselves ----------------------------------------------------

def test_notes_are_not_damaged(cooking_methods):
    """No note carries the marks of a bad text cut: unbalanced brackets, a
    figure welded onto a word, or a start in mid-sentence. The notes render
    on the published page.

    The checks are exact on purpose. "A lowercase word, then a capital" is
    also the shape of every proper noun in mid-sentence, so it is not flagged.
    """
    import re as _re
    damaged = []
    for protein, m in _all_methods(cooking_methods):
        for field in ("notes", "source_note"):
            note = m.get(field)
            if not note:
                continue
            where = f"{protein}/{m['id']}.{field}"
            if note.count("(") != note.count(")"):
                damaged.append(f"{where}: unbalanced brackets — {note[:70]!r}")
            if _re.search(r"[a-z)]\d+\s*[–-]", note):
                damaged.append(f"{where}: a figure welded onto a word — {note[:70]!r}")
            if note[:1].islower():
                damaged.append(f"{where}: starts mid-sentence — {note[:70]!r}")
    assert not damaged, "\n  ".join(damaged)


def test_every_method_has_a_short_outcome(cooking_methods):
    """The calculator's decision table answers "which method", and it can only
    do that if every row has something to say in the column. Length is the
    point: a sentence there is just the note again, and you cannot scan a
    column of sentences."""
    problems = []
    for protein, m in _all_methods(cooking_methods):
        outcome = m.get("outcome")
        if not outcome:
            problems.append(f"{protein}/{m['id']}: no outcome")
        elif len(outcome.split()) > 7:     # Helen's cap, DECISIONS §14
            problems.append(f"{protein}/{m['id']}: {len(outcome.split())} words — {outcome!r}")
    assert not problems, "\n  ".join(problems)


# --- the page renders from this data -----------------------------------------

def test_every_protein_points_at_the_charts(cooking_methods):
    """Each protein carries `chart_anchor`, the section of the temperature charts
    holding its full doneness spectrum. Not derivable from internal_temp_ref:
    several birds share one chart section. A missing anchor doesn't error —
    the link just isn't rendered, and the page dead-ends on one doneness
    figure."""
    missing = [p for p, node in cooking_methods.items() if not node.get("chart_anchor")]
    assert not missing, f"no chart_anchor for: {missing}"


def test_every_protein_has_a_noun_for_a_sentence(cooking_methods):
    """The line under a recipe's scaler ends "a different weight of {noun}."
    (#1561). A missing noun raises nothing: the page reads "weight of ."."""
    bad = {p: node.get("noun") for p, node in cooking_methods.items()
           if not isinstance(node.get("noun"), str)
           or not re.fullmatch(r"[a-z]+(?: [a-z]+)*", node["noun"])}
    assert not bad, (
        "every entry in _data/food/cooking_methods.yml needs a `noun:` in "
        f"lowercase words, as it reads mid-sentence (\"turkey crown\"): {bad}")


# --- the prose archive is the declaration of record (#400) -------------------
# The group names, sourcing prose and outbound links live in
# food/reference/cooking-methods-prose-archive.html, committed but not built,
# and nowhere else. The tests below hold it complete and tie it to the live
# data. Do not delete the archive as dead (DECISIONS §14).
from conftest import ROOT  # noqa: E402

ARCHIVE = ROOT / "food" / "reference" / "cooking-methods-prose-archive.html"


def _archive():
    assert ARCHIVE.exists(), (
        f"{ARCHIVE.relative_to(ROOT)} is missing. It holds the 35 prose blocks "
        f"and 14 sourcing notes that used to live in cooking_methods.yml's "
        f"`groups` key (#400). Nothing else has them."
    )
    return ARCHIVE.read_text(encoding="utf-8")


def _archive_group_headings():
    """Every group heading in document order, as a list.

    Some group names are shared by two proteins, so the duplicates are real:
    counting a set would accept the loss of a whole group.
    """
    return [html.unescape(m) for m in re.findall(r"<h3>(.*?)</h3>", _archive())]


def test_every_method_belongs_to_a_declared_group(cooking_methods):
    """A method whose `group` matches no group name on record is orphaned.

    `method.group` is read by assets/js/cook-schedule.js and is live data. The
    archive's headings are the declared names (#400), so a group renamed in
    the data fails here instead of stranding its prose under a heading nothing
    uses.
    """
    headings = _archive_group_headings()
    assert len(headings) == 21, (
        f"expected 21 group headings in the archive, found {len(headings)}"
    )
    declared = set(headings)
    orphans = []
    for protein, node in cooking_methods.items():
        for m in node["methods"]:
            if m.get("group") and m["group"] not in declared:
                orphans.append(f"{protein}/{m['id']}: group {m['group']!r} "
                               f"is on no method group heading in the archive")
    assert not orphans, "\n  ".join(orphans)


def test_every_group_note_names_a_group_of_its_own_protein(cooking_methods):
    """`group_notes` is keyed by a group's name as its rows write it, and
    cook-timer.js prints the sentence under that heading. A key that matches
    no row's `group` prints nowhere, silently."""
    seen, stray = 0, []
    for protein, node in cooking_methods.items():
        groups = {m.get("group") for m in node["methods"]}
        for name, sentence in (node.get("group_notes") or {}).items():
            seen += 1
            if name not in groups:
                stray.append(f"{protein}: group_notes names {name!r}, which no row has")
            if not str(sentence).strip().endswith("."):
                stray.append(f"{protein}: the note under {name!r} is not a sentence")
    assert seen, "no protein has a `group_notes`, so this checked nothing"
    assert not stray, "\n  ".join(stray)


def test_gammon_comes_before_fresh_ham_and_neither_name_is_bare(cooking_methods):
    """A raw gammon wants 70°C and a fresh ham comes out at 56°C, so reading
    the wrong group undercooks a cured joint. Gammon's rows come first, in a
    group whose name says "Gammon", and the fresh rows' name says what a
    fresh ham is. The methods page draws groups in the data's order."""
    rows = cooking_methods["ham"]["methods"]
    names = []
    for m in rows:
        name = m["group"].split(" — ")[0]
        if name not in names:
            names.append(name)
    assert names == ["Gammon (raw, cured)", "Fresh ham (uncured pork leg)"], names
    groups = [m["group"].split(" — ")[0] for m in rows]
    assert groups == sorted(groups, key=names.index), (
        "a fresh ham row sits among the gammon rows: " + ", ".join(m["id"] for m in rows))
    for m in rows:
        cured = m["group"].startswith("Gammon")
        refs = m["temp_ref"] if isinstance(m["temp_ref"], str) else " ".join(m["temp_ref"].values())
        assert refs.startswith("ham.gammon") == cured, (
            f"{m['id']} is under {m['group']!r} but reads {refs!r}")
    assert cooking_methods["ham"]["label"] == "Ham or gammon"


def test_prose_blocks_survived_the_move_to_the_archive():
    """The archive's prose blocks and sources notes must not quietly shrink.

    The archive is rendered by nothing, so a lost paragraph is invisible in
    every other way (#400). The counts are pinned in the asserts.
    """
    text = _archive()
    total = len(re.findall(r'class="archive-prose"', text))
    sources = text.count('data-kind="sources"')
    assert total == 35, f"expected 35 prose blocks in the archive, found {total}"
    assert sources == 14, f"expected 14 sources notes, found {sources}"


def test_outbound_links_are_still_in_the_archive():
    """The only outbound links live INSIDE the recipe-source notes.

    Flattening a source note to plain text would lose them without changing a
    visible word of prose, so they get their own assertion.
    """
    text = _archive()
    for domain in ("waitrose.com", "jamieoliver.com", "goodto.com"):
        assert domain in text, (
            f"outbound link to {domain} has been lost from "
            f"{ARCHIVE.relative_to(ROOT)} — it exists nowhere else")
    anchors = text.count("<a ")
    assert anchors == 14, f"expected 14 links in the archive, found {anchors}"


def test_the_data_file_is_not_empty(cooking_methods):
    """A floor: the data file holds the proteins and methods it should.

    Almost every other test here is "for every method…", which is trivially
    true of an empty file, so the shape is asserted before anything about it.
    """
    assert len(cooking_methods) == 14, (
        f"expected 14 proteins with timings, found {len(cooking_methods)}: "
        f"{sorted(cooking_methods)}"
    )
    total = sum(len(node["methods"]) for node in cooking_methods.values())
    assert total == 85, (
        f"expected 85 methods, found {total}: the rows the temperature "
        f"research settled (model_instructions/RECORD.md), a jointed row per "
        f"whole bird, and a row per crown"
    )


def test_a_jointed_crown_is_timed_at_the_recorded_crown_share(cooking_methods):
    """A part timed by weight takes its share of the bird from
    carcass_shares.yml, the sourced figure, never a number of its own."""
    shares = yaml.safe_load((ROOT / "_data" / "food" / "carcass_shares.yml").read_text(encoding="utf-8"))
    used, wrong = 0, []
    for protein, m in _all_methods(cooking_methods):
        for part in m.get("parts") or []:
            if "weight_share" in part:
                used += 1
                if part["weight_share"] != shares["crown_share"]:
                    wrong.append(f"{protein}/{m['id']} {part['part']}: {part['weight_share']}")
    assert used, "no jointed part is timed by weight; turkey's crown should be"
    assert not wrong, f"not the crown_share {shares['crown_share']}: " + ", ".join(wrong)


def test_no_method_has_a_weight_threshold(cooking_methods):
    """A flat figure that changes at a weight puts a cliff in the timing:
    100 g more bird, 20 minutes more cooking (DECISIONS §14)."""
    def threshold_keys(node):
        if isinstance(node, dict):
            for key, value in node.items():
                if "_over" in key:
                    yield key
                yield from threshold_keys(value)
        elif isinstance(node, list):
            for item in node:
                yield from threshold_keys(item)

    bad = [f"{p}/{m['id']}: {key}" for p, m in _all_methods(cooking_methods)
           for key in threshold_keys(m)]
    assert not bad, "these rows time by a weight threshold:\n  " + "\n  ".join(bad)


def test_a_turkey_crowns_time_rises_smoothly_with_the_bird(cooking_methods):
    """The page's own arithmetic on the real rows, from a 2 to a 12 kg bird:
    no step up in weight may shorten the crown, or add over 2 minutes."""
    import json as _json
    import subprocess as _subprocess
    jointed = next(m for m in cooking_methods["turkey"]["methods"] if m["shape"] == "parts")
    script = (
        "const CS = require('./assets/js/cook-schedule.js');"
        "const row = JSON.parse(process.argv[1]), out = [];"
        "for (let i = 20; i <= 120; i++) {"
        "  const crown = CS.partTimes(row, i / 10, null, [row]).find(p => p.part === 'crown');"
        "  out.push([i / 10, crown.hi]);"
        "}"
        "console.log(JSON.stringify(out));")
    done = _subprocess.run(["node", "-e", script, _json.dumps(jointed)], cwd=ROOT,
                           capture_output=True, text=True, timeout=30)
    assert done.returncode == 0, done.stderr
    times = _json.loads(done.stdout)
    assert len(times) == 101
    bad = [f"{kg} kg: {hi - before:+.1f} min on the step before"
           for (_, before), (kg, hi) in zip(times, times[1:])
           if not 0 < hi - before <= 2]
    assert not bad, "the crown's longest time jumps:\n  " + "\n  ".join(bad)


def test_a_measured_band_has_both_ends(cooking_methods):
    """The page names a band only when the weight is outside it, so a band
    with an end missing would never, or always, show."""
    bad = [f"{p}/{m['id']}" for p, m in _all_methods(cooking_methods)
           if m.get("measured_on") and not (m.get("weight_min") and m.get("weight_max")
                                            and m["weight_min"] <= m["weight_max"])]
    assert not bad, "measured_on without a weight_min–weight_max: " + ", ".join(bad)


def test_no_method_takes_the_crown_off_a_roasting_bird(cooking_methods):
    """Roasting a bird whole, then taking the crown off early to let the legs
    catch up, is not a method here: a bird is jointed before it cooks, or
    roasted whole (DECISIONS §14)."""
    import re as _re
    early = _re.compile(r"crown\b.{0,40}\b(off|out|remov\w*)\b.{0,20}\b(early|first|before)"
                        r"|\b(early|first)\b.{0,30}\bcrown\b.{0,20}\b(off|out|remov\w*)", _re.I)
    hits = []
    for protein, m in _all_methods(cooking_methods):
        text = " ".join(str(m.get(k) or "") for k in
                        ("id", "name", "outcome", "timing", "covering", "notes", "oven"))
        if _re.search(r"crown.?off|off.?early", m["id"]) or early.search(text):
            hits.append(f"{protein}/{m['id']}: {m.get('name')!r}")
    assert not hits, (
        "these rows roast a bird whole and take the crown off early, which "
        "Helen has ruled out; joint the bird first instead:\n  " + "\n  ".join(hits))


def test_a_kitchen_note_names_an_entry_on_the_page(cooking_methods):
    """A row's `kitchen_note` is an anchor on Kitchen Notes. A wrong one
    links locally to the top of that page, and nothing notices."""
    import re as _re
    page = (pathlib.Path(__file__).resolve().parent.parent
            / "food" / "reference" / "kitchen-notes.html").read_text(encoding="utf-8")
    ids = set(_re.findall(r'id="([^"]+)"', page))
    bad, named = [], 0
    for protein, m in _all_methods(cooking_methods):
        if m.get("kitchen_note"):
            named += 1
            if m["kitchen_note"] not in ids:
                bad.append(f"{protein}/{m['id']}: kitchen_note {m['kitchen_note']!r} is not an id on kitchen-notes.html")
    assert named, "no method names a kitchen_note: this test checked nothing"
    assert not bad, "\n  ".join(bad)


def _recipe_steps(fm):
    """Every method step's text, from `method:` and `method_groups:` alike."""
    steps = []
    for step in fm.get("method") or []:
        steps.append(step.get("step") if isinstance(step, dict) else step)
    for group in fm.get("method_groups") or []:
        for step in group.get("steps") or []:
            steps.append(step.get("step") if isinstance(step, dict) else step)
    return [str(t) for t in steps if t]


def _published_recipes():
    import yaml as _yaml
    for path in sorted(pathlib.Path("_food_recipes").glob("*.md")):
        raw = path.read_text(encoding="utf-8")
        yield path, (_yaml.safe_load(raw.split("---")[1]) or {})


DONENESS_LINK = re.compile(r"\[([^\]]*)\]\(#doneness\)")
# "[42–44°C for medium rare]", "[at least 75°C]", "[70°C]": the figure is the
# link, and a level travels inside it because the two are a pair (DECISIONS §14).
LINK_TEXT = re.compile(r"^(?:at least )?\d+(?:–\d+)?°C(?: for ([a-z ]+))?$")


def test_a_step_says_its_temperature_one_way(internal_temperatures):
    """A step names the temperature to cook to as "reads [figure]", the
    figure itself the link to the chart, with "for <level>" inside the link
    where the node has levels and never where it has none. No signposts
    ("check the chart"), no "internal temperature of", and no link to the
    methods page, which the chart under the recipe carries instead."""
    problems, links = [], 0
    for path, fm in _published_recipes():
        node, _ = resolve_ref(internal_temperatures, fm.get("internal_temp_ref") or "")
        levels = node.get("rests_to") if isinstance(node, dict) else None
        levels = {k.replace("_", " ") for k in levels} if isinstance(levels, dict) else set()
        for text in _recipe_steps(fm):
            if re.search(r"internal temp", text, re.I):
                problems.append(f"{path.name}: says 'internal temperature'; write 'reads [figure]' -- {text[:80]!r}")
            if "cooking-methods-and-timings" in text:
                problems.append(f"{path.name}: a step links to the methods page; `cooking_methods:` puts it under the chart")
            for label in DONENESS_LINK.findall(text):
                links += 1
                m = LINK_TEXT.match(label)
                if not m:
                    problems.append(f"{path.name}: [{label}](#doneness) is not a figure")
                elif levels and m.group(1) not in levels:
                    problems.append(f"{path.name}: [{label}] needs 'for <level>', one of {sorted(levels)}")
                elif not levels and m.group(1):
                    problems.append(f"{path.name}: [{label}] names a level its node does not have")
    assert links, "no step links a figure to #doneness: this test checked nothing"
    assert not problems, "\n  ".join(problems)


def test_a_wired_recipe_names_its_methods_page_entry(cooking_methods):
    """`cooking_methods:` gives the chart's "cook it another way" link its
    animal; poultry and slow cooks cannot be told apart from the ref. Fish has
    no entry on the methods page, so a fish recipe names none."""
    valid = set(cooking_methods)
    problems, wired, fish = [], 0, 0
    for path, fm in _published_recipes():
        ref = fm.get("internal_temp_ref") or ""
        if not ref:
            if fm.get("cooking_methods"):
                problems.append(f"{path.name}: `cooking_methods:` with no internal_temp_ref")
            continue
        if ref.startswith("fish."):
            fish += 1
            if fm.get("cooking_methods"):
                problems.append(f"{path.name}: `cooking_methods:` on a fish recipe; the methods page has no fish")
            continue
        wired += 1
        if fm.get("cooking_methods") not in valid:
            problems.append(f"{path.name}: `cooking_methods: {fm.get('cooking_methods')}` is not one of {sorted(valid)}")
    assert wired, "no meat recipe has an internal_temp_ref: this test checked nothing"
    assert fish, "no fish recipe has an internal_temp_ref: the fish branch checked nothing"
    assert not problems, "\n  ".join(problems)


def test_temperatures_written_into_method_text_match_the_data(internal_temperatures):
    """A figure typed into a method step has to agree with the data behind it.

    Front matter is never Liquid-templated (MANUAL §4), so a temperature in a
    step is typed by hand and duplicates the data.

    Scoped to steps that link to `#doneness`: no parser can tell an oven
    temperature from an internal one, and the link declares what the number
    means. Adding the link is what opts a step in.
    """
    import pathlib as _p
    import re as _re
    import yaml as _yaml

    problems = []
    for path in sorted(_p.Path("_food_recipes").glob("*.md")):
        raw = path.read_text(encoding="utf-8")
        if "#doneness" not in raw:
            continue
        fm = _yaml.safe_load(raw.split("---")[1])
        ref = fm.get("internal_temp_ref")
        if not ref:
            problems.append(f"{path.name}: links to #doneness with no internal_temp_ref")
            continue

        node, _ = resolve_ref(internal_temperatures, ref)
        if not node:
            continue                    # other tests own an unresolvable ref

        # Any figure the node holds is fair to quote: a step may name the
        # out-at for one way of cooking and the rests-to for another level.
        allowed = set()
        for _, pair in _pairs(node):
            allowed.add((pair[0], pair[1] if pair[1] is not None else pair[0]))

        for text in _recipe_steps(fm):
            if "#doneness" not in text:
                continue
            # A linked step carries both kinds of temperature ("roast at
            # 170–180°C fan ... take it out at 52–54°C"). House style tells
            # them apart: an oven temperature says "fan" (MANUAL §5) and an
            # internal one never does.
            for lo, hi in _re.findall(r"(\d+)\s*[–-]\s*(\d+)\s*°C(?!\s*fan)", text):
                if (int(lo), int(hi)) not in allowed:
                    problems.append(
                        f"{path.name}: step says {lo}–{hi}°C beside its "
                        f"#doneness link, but {ref} offers "
                        f"{sorted(allowed) or 'nothing'}"
                    )

    assert not problems, "\n  ".join(problems)


# Deliberately not tested: cook_time against the sum of the method's timings.
# A clock figure cannot answer "is it done", and the link to the temperatures
# chart can. Do not add that test; fix the recipe where the arithmetic matters.


# --- coverage: recipes that should carry a temperature and do not ------------
# Everything above validates recipes that opted in. This is the inverse: a
# published recipe about a protein the data covers needs an internal_temp_ref
# or an entry in NO_TEMPERATURE_BECAUSE, where each opt-out carries its reason.
#
# star_ingredient is the primary signal, because it is a declared vocabulary
# and free text is not ("mutton leg" files under lamb). Only families the data
# holds a node for are listed: `shellfish` joins when a shellfish node exists.
STAR_INGREDIENTS_WITH_DATA = {
    "beef", "duck", "game", "lamb", "pork", "poultry", "oily fish", "white fish",
}

# The fallback, used only when a recipe declares no star ingredient at all.
PROTEIN_WORDS = {
    "mutton": "lamb", "hogget": "lamb",
    "chicken": "poultry", "turkey": "poultry", "goose": "poultry", "duck": "poultry",
    "beef": "beef", "steak": "beef", "oxtail": "beef", "brisket": "beef",
    "pork": "pork", "gammon": "ham", "ham": "ham",
    "lamb": "lamb", "salmon": "fish", "tuna": "fish", "trout": "fish",
    "cod": "fish", "haddock": "fish", "mackerel": "fish", "sea bass": "fish",
}

NO_TEMPERATURE_BECAUSE = {
    # Not the dish. The protein is a stock, a garnish or an accompaniment.
    "pancetta-white-bean-stew": "pancetta is cured and diced, not a cut cooked to a temperature",
    "smoked-mackerel-pate": "the mackerel arrives smoked; nothing is cooked",
    "mini-chicken-pot-pies": "the chicken goes in already cooked (leftover roast)",
    "toad-in-the-hole": "sausages; pork.joint is loin and leg joints, "
                        "slow_cooked is whole shoulder and belly, and neither is "
                        "a thing you probe",
    "cranberry-soy-glazed-cocktail-sausages": "cocktail sausages; too small to "
                                              "probe, and no entry covers sausages",

    # A cut the data doesn't cover: each names a real gap in
    # internal_temperatures.yml.
    "cumin-mint-lamb-skewers": "grilled shoulder chunks; lamb.joint is joints and "
                               "slow_cooked is a whole shoulder, neither is this",
    "chicken-a-la-king": "diced breast in a sauce; no figure for pieces",
    "venison-chicken-liver-armagnac-terrine-pistachios":
        "a layered terrine of chicken mousseline, livers and venison; the "
        "method probes its own 70°C centre, and no entry covers a terrine",

    # A cut where the figure exists and does not apply: right about the cut and
    # useless in the method, because no step probes anything. A braise of any
    # meat is this kind (DECISIONS §14).
    "chicken-cider-stew": "thighs and drumsticks braised; a braise takes no temperature",
    "coq-au-riesling": "legs braised in Riesling; a braise takes no temperature",
    "coq-au-sauternes": "legs braised in Sauternes; a braise takes no temperature",
    "coq-au-vin-jaune-aux-morilles": "legs braised in vin jaune; a braise takes no temperature",
    "chicken-sorrel-potato-stew": "leg braised; a braise takes no temperature",
    "indonesian-chicken-curry-gulai-ayam": "thighs simmered in a curry; a braise takes no temperature",
    "thai-green-chicken-curry": "chicken simmered in a curry; a braise takes no temperature",
    # If youvetsi goes back to off-the-bone pieces, wire beef.tough_cuts in
    # and take its entry out.
    "youvetsi": "short rib blocks braised whole for 3 hrs; the meat is done when "
                "it falls off the bone, and no step probes anything — "
                "beef.tough_cuts is right about the cut and irrelevant to the "
                "method",
    "slow-cooked-duck-legs-confit": "confit; done when tender, and no step probes anything",
    "duck-leg-barley-casserole": "legs braised for hours; a braise takes no temperature",
    "sticky-oxtail-stew": "oxtail pieces braised; a braise takes no temperature",
    "miso-ginger-braised-pork-belly": "belly braised in pieces; a braise takes no temperature",
    "slow-cooked-beef-short-ribs-red-wine": "short ribs braised under foil; done when they fall "
                                            "off the bone, and no step probes anything",
    "vietnamese-spiced-braised-venison-haunch": "a rolled haunch braised until tender; "
                                                "a braise takes no temperature",

    # Too thin to probe: cooked by thickness and by eye.
    "pan-fried-mackerel-fillets-beetroot-fennel": "thin fillets, pan-fried in minutes; too thin to probe",
    "sole-meuniere": "thin fillets, pan-fried in minutes; too thin to probe",

    # Fish cooked by eye: the figure exists, and the method never asks for it.
    "trout-caesar-salad": "cooked by eye; no step probes anything",
    "grilled-fish-sesame-ginger-cold-noodle-salad": "cooked by eye; no step probes anything",
    "miso-blackened-cod": "cooked by eye; no step probes anything",
    "miso-cod-ramen": "cooked by eye; no step probes anything",
}


def test_every_recipe_with_a_known_protein_has_a_temperature_or_a_reason():
    import re as _re
    import yaml as _yaml

    missing = []
    for path in sorted(pathlib.Path("_food_recipes").glob("*.md")):
        raw = path.read_text(encoding="utf-8")
        if not raw.startswith("---"):
            continue
        fm = _yaml.safe_load(raw.split("---")[1]) or {}
        if fm.get("internal_temp_ref") or path.stem in NO_TEMPERATURE_BECAUSE:
            continue
        # A declared star wins outright: a glaze starred "fruit" is not a
        # duck recipe however much duck its ingredients mention. The free-text
        # net is a fallback for a recipe with no star, not a second opinion.
        star = (fm.get("star_ingredient") or "").strip().lower()
        if star:
            hits = [star] if star in STAR_INGREDIENTS_WITH_DATA else []
        else:
            mains = [str(x).lower() for x in (fm.get("main_ingredients") or [])]
            hits = sorted({fam for word, fam in PROTEIN_WORDS.items()
                           if any(_re.search(rf"\b{word}\b", m) for m in mains)})
        if hits:
            missing.append(f"{path.stem}: names {hits} — add an internal_temp_ref, "
                           f"or an entry in NO_TEMPERATURE_BECAUSE saying why not")
    assert not missing, "\n  ".join(missing)


def test_the_opt_out_list_has_no_stale_entries():
    """An opt-out for a recipe that has since been wired, renamed or deleted is
    worse than no entry: it silently exempts nothing while looking like a
    decision someone made."""
    import yaml as _yaml
    stale = []
    for slug in NO_TEMPERATURE_BECAUSE:
        path = pathlib.Path("_food_recipes") / f"{slug}.md"
        if not path.exists():
            stale.append(f"{slug}: no such recipe")
            continue
        fm = _yaml.safe_load(path.read_text(encoding="utf-8").split("---")[1]) or {}
        if fm.get("internal_temp_ref"):
            stale.append(f"{slug}: now wired to {fm['internal_temp_ref']}, so the opt-out is dead")
    assert not stale, "\n  ".join(stale)


def test_chart_anchors_point_at_sections_that_exist(internal_temperatures):
    """Every chart_anchor has to match an id on the temperatures page.

    A wrong one doesn't error anywhere: the recipe's link renders, resolves to
    a real page and lands at the top of it, which reads as a missing scroll.
    It happens whenever a section of that page is renamed.
    """
    page = pathlib.Path("food/reference/internal-temperatures.html")
    if not page.exists():
        pytest.skip("the temperatures page has moved; nothing to check against")
    ids = set(re.findall(r'id="([^"]+)"', page.read_text(encoding="utf-8")))

    broken = []
    for path, node in _walk(internal_temperatures):
        anchors = [node.get("chart_anchor")] + list((node.get("chart_anchors") or {}).values())
        for anchor in filter(None, anchors):
            if anchor not in ids:
                broken.append(f"{'.'.join(path)}: chart anchor {anchor!r} — "
                              f"the page has {sorted(i for i in ids if i != 'top')}")
    assert not broken, "\n  ".join(broken)


def test_a_cut_with_its_own_chart_is_a_way_of_cooking_its_node_has(internal_temperatures):
    """`chart_anchors` maps a way of cooking to its own chart's id; a key the
    node does not cook that way is a link no recipe can reach."""
    stray = []
    for path, node in _walk(internal_temperatures):
        for cooking in node.get("chart_anchors") or {}:
            if cooking not in (node.get("out_at") or {}):
                stray.append(f"{'.'.join(path)}: chart_anchors names {cooking!r}")
    assert not stray, "\n  ".join(stray)


def test_every_chart_a_recipe_can_draw_has_a_name(internal_temperatures):
    """A recipe's chart heading reads "Doneness: <name>" (#1499): the node's
    `chart_name`, or a cut's own in `chart_names`. A chart with an anchor and
    no name falls back to a bare "Doneness", silently, and a cut with its own
    chart would wear its joint's name."""
    seen, missing = 0, []
    for path, node in _walk(internal_temperatures):
        if not node.get("chart_anchor"):
            continue
        seen += 1
        if not str(node.get("chart_name") or "").strip():
            missing.append(f"{'.'.join(path)}: no chart_name")
        names = node.get("chart_names") or {}
        for cooking in node.get("chart_anchors") or {}:
            if not str(names.get(cooking) or "").strip():
                missing.append(f"{'.'.join(path)}: chart_names lacks {cooking!r}")
        for cooking in names:
            if cooking not in (node.get("chart_anchors") or {}):
                missing.append(f"{'.'.join(path)}: chart_names names {cooking!r}, "
                               "which has no chart of its own")
    assert seen, "no node has a chart_anchor, so this checked nothing"
    assert not missing, "\n  ".join(missing)


def test_every_figure_a_recipe_can_point_at_has_a_chart_anchor(internal_temperatures):
    """Anchors have to be PRESENT, not just valid when present.

    test_chart_anchors_point_at_sections_that_exist cannot see a node that has
    none, and a missing anchor breaks nothing visible: the chart draws and the
    link to the rest of the spectrum is silently omitted. Any node carrying a
    figure can be named in a recipe's internal_temp_ref, so it needs one.
    """
    orphans = []
    for path, node in _figure_nodes(internal_temperatures):
        lineage = [internal_temperatures]
        for key in path:
            lineage.append(lineage[-1][key])
        if not any(isinstance(n, dict) and n.get("chart_anchor") for n in lineage):
            orphans.append(".".join(path))
    assert not orphans, (
        "these nodes hold a figure a recipe can point at, but no chart_anchor, "
        "so their 'more temperatures' link is silently omitted:\n  "
        + "\n  ".join(orphans)
    )


@pytest.mark.parametrize("script", ["build_cooking_methods.py",
                                    "build_cooking_methods_prose.py"])
def test_the_cooking_method_generators_refuse_the_hand_edited_file(script):
    """#1383, DECISIONS §14. Run against a copy of the real data file in this
    repo's `tmp/`, never the file itself: each script must exit non-zero and
    leave the copy byte for byte, since a run would erase the hand edits."""
    import shutil
    import subprocess
    import sys

    work = ROOT / "tmp" / f"test-generator-refuses-{script[:-3]}"
    data = work / "_data" / "food" / "cooking_methods.yml"
    shutil.rmtree(work, ignore_errors=True)
    data.parent.mkdir(parents=True)
    real = (ROOT / "_data" / "food" / "cooking_methods.yml").read_text(encoding="utf-8")
    data.write_text(real, encoding="utf-8")
    try:
        run = subprocess.run([sys.executable, str(ROOT / "scripts" / script)],
                             cwd=work, capture_output=True, text=True, timeout=60)
        assert run.returncode != 0 and "refused" in run.stderr, (
            f"scripts/{script} did not refuse the hand-edited cooking_methods.yml "
            f"(exit {run.returncode}): {run.stdout[-300:]}{run.stderr[-300:]}")
        assert data.read_text(encoding="utf-8") == real, (
            f"scripts/{script} wrote to cooking_methods.yml before refusing.")
    finally:
        shutil.rmtree(work, ignore_errors=True)
