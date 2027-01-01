#!/usr/bin/env python3
"""Report food recipes whose tags disagree with what the title says.

    python3 scripts/check_food_tags.py              # drafts and published
    python3 scripts/check_food_tags.py --drafts     # drafts only
    python3 scripts/check_food_tags.py --published  # published only

A report: it writes nothing and it is not a test. Food tags cannot be derived
the way cocktail moods are, because the only tags the data can see are the
ones the title already states, so there is no food deriver. What the reliable
rules are good for is a list to have open while proofreading: "salad" in the
title and no `salad` tag.

The hints are data: `tag_hints` in _data/food/taxonomy.yml. It reads that, and
the recipes in `_food_recipes/` and `_food_drafts/`.

A line here is "worth an eye", not "wrong". A chicken and chorizo stew may be
about the pork, and a savoury recipe with flour and sugar in it is not a bake.
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
TAXONOMY = ROOT / "_data" / "food" / "taxonomy.yml"
FOLDERS = {"published": ROOT / "_food_recipes", "drafts": ROOT / "_food_drafts"}
FRONT_MATTER = re.compile(r"\A---\n(.*?)\n---", re.S)


def has_word(text, word):
    """`word` as a whole word in `text`, with or without a plural `s`.

    Whole words, because `cod` is inside `codswallop` and `ham` inside
    `Graham`; and the plural because a title says "Prawns" as often as
    "Prawn". Case is ignored.
    """
    return re.search(rf"(?<![a-z]){re.escape(word.lower())}s?(?![a-z])",
                     str(text).lower()) is not None


def ingredient_text(fm):
    parts = []
    for group in fm.get("ingredient_groups") or []:
        for item in (group or {}).get("items") or []:
            if isinstance(item, dict):
                parts.append(str(item.get("item", "")))
    return " | ".join(parts)


def prose(fm):
    """Everything the recipe SAYS: tagline, every method step, every note.

    `method_groups` as well as `method`: many recipes write their steps in
    named groups.
    """
    parts = [str(fm.get("tagline") or "")]

    def step(s):
        if isinstance(s, dict):
            return f"{s.get('step', '')} {s.get('note', '')}"
        return str(s)

    parts += [step(s) for s in fm.get("method") or []]
    for group in fm.get("method_groups") or []:
        parts += [step(s) for s in (group or {}).get("steps") or []]
    for note in fm.get("notes") or []:
        parts.append(f"{note.get('label', '')} {note.get('text', '')}"
                     if isinstance(note, dict) else str(note))
    return " ".join(parts)


def fires(hint, fm):
    """The words that made this hint fire, or [] if it did not."""
    title = fm.get("title", "")
    found = [w for w in hint.get("title") or [] if has_word(title, w)]
    if found:
        return found
    said = prose(fm).lower()
    found = [p for p in hint.get("text_any") or [] if p.lower() in said]
    if found:
        return found[:1]
    wanted = hint.get("ingredients_all") or []
    text = ingredient_text(fm)
    if wanted and all(has_word(text, w) for w in wanted):
        return list(wanted)
    return []


def check(fm, hints):
    """[(tag, why)] the recipe may be missing, from its front matter."""
    tags = [str(t) for t in fm.get("tags") or []]
    missing = []
    for tag, hint in (hints.get("tags") or {}).items():
        words = fires(hint, fm)
        if words and tag not in tags:
            where = ("title says" if hint.get("title")
                     else "the recipe says" if hint.get("text_any")
                     else "ingredients include")
            missing.append((tag, f"{where} {' and '.join(repr(w) if hint.get('text_any') else w for w in words)}"))
    return missing


def clashes(fm, hints):
    """(tag, other) for each pair of tags taxonomy.yml says never sit together."""
    tags = {str(t) for t in fm.get("tags") or []}
    return [(tag, other) for tag, others in (hints.get("clashes") or {}).items()
            if tag in tags for other in others if other in tags]


def load(folder):
    for path in sorted(folder.rglob("*.md")):
        match = FRONT_MATTER.match(path.read_text(encoding="utf-8"))
        if not match:
            continue
        try:
            fm = yaml.safe_load(match.group(1)) or {}
        except yaml.YAMLError:
            continue
        if "ingredient_groups" in fm:
            yield path, fm


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    which = parser.add_mutually_exclusive_group()
    which.add_argument("--drafts", action="store_true", help="drafts only")
    which.add_argument("--published", action="store_true", help="published only")
    args = parser.parse_args(argv)

    hints = (yaml.safe_load(TAXONOMY.read_text(encoding="utf-8")) or {}).get("tag_hints") or {}
    if not hints:
        sys.exit("taxonomy.yml has no `tag_hints`; nothing to check against.")

    names = ["drafts"] if args.drafts else ["published"] if args.published else ["published", "drafts"]
    for name in names:
        folder = FOLDERS[name]
        if not folder.is_dir():
            print(f"\n{name}: {folder.name}/ is absent (a separate private repo; clone it first).")
            continue
        tag_rows, clash_rows, scanned = [], [], 0
        for path, fm in load(folder):
            scanned += 1
            clash_rows += [(a, b, path.stem) for a, b in clashes(fm, hints)]
            tag_rows += [(tag, path.stem, why) for tag, why in check(fm, hints)]
        print(f"\n{'=' * 70}\n{name}: {scanned} recipes")
        print(f"\n  Two tags that never sit together ({len(clash_rows)})")
        for a, b, slug in sorted(clash_rows):
            print(f"    {a} + {b}  {slug}")
        print(f"\n  A tag the recipe may be missing ({len(tag_rows)})")
        for tag, slug, why in sorted(tag_rows):
            print(f"    {tag:10s} {slug}  ({why})")
    print("\nNothing was written. Every line is worth an eye, not a verdict.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
