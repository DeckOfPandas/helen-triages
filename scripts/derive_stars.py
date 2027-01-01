#!/usr/bin/env python3
"""Derive a food recipe's `star_ingredients`: the shop groups it belongs to.

    python3 scripts/derive_stars.py               # report, write nothing
    python3 scripts/derive_stars.py --write       # write the drafts
    python3 scripts/derive_stars.py --write --published
    python3 scripts/derive_stars.py --only <slug>
    python3 scripts/derive_stars.py --unclaimed   # fresh things in no group

It reads `_data/food/stars.yml`, `_food_recipes/`, `_food_magic_bag/` and
`_food_drafts/`, and writes one line, `star_ingredients: [...]`, as text. A
published recipe is written only with `--published`, because changing one costs
Helen's proofread unless she has agreed it (DECISIONS §4.0).

A recipe is in every group that its title names, or that its first
`main_ingredients` entry belongs to. A title word counts only where the
recipe buys it, so "fennel" made with fennel seeds is not greens.
`star_by_hand: true` keeps the list the file has. `groups_for` is the one
function this script, scripts/tidy_drafts.py and the tests all call.
"""
from __future__ import annotations

import argparse
import collections
import functools
import pathlib
import re
import sys
import unicodedata

import yaml

LOADER = getattr(yaml, "CSafeLoader", yaml.SafeLoader)

ROOT = pathlib.Path(__file__).resolve().parent.parent
VOCAB = ROOT / "_data" / "food" / "stars.yml"
PUBLISHED = (ROOT / "_food_recipes", ROOT / "_food_magic_bag")
DRAFTS = ROOT / "_food_drafts"

FRONT_MATTER = re.compile(r"\A---[ \t]*\n(.*?\n)---[ \t]*(?:\n|\Z)", re.S)
STARS_LINE = re.compile(r"^star_ingredients:.*\n", re.M)
STAR_LINE = re.compile(r"^star_ingredient:.*\n", re.M)
MAINS_LINE = re.compile(r"^main_ingredients:.*\n", re.M)


def fold(text) -> str:
    """Lower case, no accents or apostrophes, hyphens as spaces."""
    s = unicodedata.normalize("NFKD", str(text))
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    return re.sub(r"\s+", " ", re.sub(r"['‘’]", "", s).replace("-", " ")).strip()


def words_of(phrase: str) -> str:
    """`phrase` as whole words, singular or plural; `*` is any one word."""
    words = fold(phrase).split()
    last = words.pop()
    if last.endswith("y") and last[-2] not in "aeiou":
        tail = re.escape(last[:-1]) + "(?:y|ies)"
    elif last.endswith(("o", "h", "s")):
        tail = re.escape(last) + "(?:es|s)?"
    else:
        tail = re.escape(last) + "s?"
    head = "".join((r"\w+" if w == "*" else re.escape(w)) + " " for w in words)
    return head + tail


def any_of(phrases) -> re.Pattern:
    """One pattern for them all, the longest first. `lastindex - 1` is the
    place, in `phrases`, of the one that matched."""
    return re.compile(r"(?<!\w)(?:" + "|".join(f"({words_of(p)})" for p in phrases) + r")(?!\w)")


Hit = collections.namedtuple("Hit", "group kind word start")


class Stars:
    """stars.yml, compiled. `kind` is `words`, `gives_way` or `title_only`."""

    KINDS = ("words", "gives_way", "title_only")

    def __init__(self, vocab: dict):
        self.order = [g["name"] for g in vocab["groups"]]
        self.buttons = [g["name"] for g in vocab["groups"] if g.get("button", True)]
        self.terms = [(w, g["name"], k) for g in vocab["groups"]
                      for k in self.KINDS for w in g.get(k) or []]
        ruled_out = [(w, None, "no_group") for w in vocab.get("no_group") or []]
        self._longest = sorted(self.terms + ruled_out, key=lambda t: -len(fold(t[0])))
        self._terms = any_of([w for w, _, _ in self._longest])
        self._never = any_of(vocab["never"])
        self._cuts = any_of(vocab["cuts"])
        self._either = [(any_of([w]), w, gs) for w, gs in vocab["either"].items()]
        self.claims = functools.lru_cache(maxsize=None)(self._claims)

    @staticmethod
    def _blank(rx, text):
        return rx.sub(lambda m: "#" * len(m.group()), text)

    def _claims(self, text) -> tuple[list[Hit], str]:
        """Every vocabulary word in `text`, in order, and what none claimed. A
        word ruled out of every group is a hit whose group is None."""
        whole = fold(text)
        rest = self._blank(self._never, whole)
        found = [Hit(*self._longest[m.lastindex - 1][1:], m.group(), m.start())
                 for m in self._terms.finditer(rest)]
        rest = self._blank(self._terms, rest)
        return [h for h in found if not self._cut_of_another(h, found, whole)], rest

    def hits(self, text) -> list[Hit]:
        """The group words in `text`."""
        return [h for h in self.claims(text)[0] if h.group]

    def _cut_of_another(self, hit, found, whole) -> bool:
        return bool(self._cuts.fullmatch(hit.word)) and any(
            o.group not in (None, hit.group) and o.start < hit.start
            and re.fullmatch(r" (?:\w+ )?", whole[o.start + len(o.word):hit.start])
            for o in found)

    def title_groups(self, fm: dict) -> list[Hit]:
        """The title's hits that the recipe also buys."""
        bought = [self.hits(x) for x in lines(fm)]
        by_group = collections.defaultdict(set)
        for hit in (h for hs in bought for h in hs):
            by_group[hit.group].add(hit.word.split()[0].rstrip("s"))
        found, rest = self.claims(fm.get("title") or "")
        out = []
        for h in (h for h in found if h.group):
            # Fennel is the one word that is also a spice the recipe may buy.
            if h.word.startswith("fennel"):
                if "fennel" in by_group[h.group]:
                    out.append(h)
            elif h.group in by_group:
                out.append(h)
        for rx, word, groups in self._either:
            m = rx.search(rest)
            for g in groups if m else ():
                if any(h.group == g and (word != "bean" or "bean" in h.word)
                       for hs in bought for h in hs):
                    out.append(Hit(g, "words", m.group(), m.start()))
        return out

    def groups_for(self, fm: dict) -> list[str]:
        """The groups this recipe belongs to, in shop order."""
        if fm.get("star_by_hand") is True:
            return list(fm.get("star_ingredients") or [])
        first = (fm.get("main_ingredients") or [""])[0]
        found = self.title_groups(fm)
        found += [h for h in self.hits(first) if h.kind != "title_only"]
        leads = any(h.kind == "words" and h.group in self.buttons
                    or h.group == "eggs" for h in found)
        kept = {h.group for h in found
                if not leads or not (h.kind == "gives_way" or h.group == "fruit")}
        return [g for g in self.order if g in kept]

    def unclaimed(self, name) -> bool:
        """Whether no group and no ruling covers this ingredient."""
        return not self.claims(name)[0]


@functools.lru_cache(maxsize=None)
def load() -> Stars:
    return Stars(yaml.safe_load(VOCAB.read_text(encoding="utf-8")))


def groups_for(fm: dict) -> list[str]:
    return load().groups_for(fm)


def lines(fm: dict) -> list[str]:
    """Every ingredient line and main ingredient, as text."""
    out = [str(m) for m in fm.get("main_ingredients") or []]
    for group in fm.get("ingredient_groups") or [{"items": fm.get("ingredients") or []}]:
        for item in group.get("items") or []:
            out.append(str(item.get("item") if isinstance(item, dict) else item))
    return out


def rewrite(text: str, groups: list[str]) -> str:
    """`text` with its `star_ingredients:` line set. It replaces the retired
    `star_ingredient:` line, and otherwise follows `main_ingredients:`."""
    m = FRONT_MATTER.match(text)
    if not m:
        return text
    line = "star_ingredients: [" + ", ".join(f'"{g}"' for g in groups) + "]\n"
    head = m.group(1)
    if STARS_LINE.search(head):
        new = STAR_LINE.sub("", STARS_LINE.sub(lambda _: line, head, count=1))
    elif STAR_LINE.search(head):
        new = STAR_LINE.sub(lambda _: line, head, count=1)
    else:
        new = MAINS_LINE.sub(lambda k: k.group() + line, head, count=1)
    return text[:m.start(1)] + new + text[m.end(1):]


def recipes(root: pathlib.Path):
    for path in sorted(root.rglob("*.md")) if root.is_dir() else ():
        text = path.read_text(encoding="utf-8")
        m = FRONT_MATTER.match(text) if path.name != "README.md" else None
        if m:
            yield path, text, yaml.load(m.group(1), LOADER) or {}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--write", action="store_true", help="write the drafts")
    ap.add_argument("--published", action="store_true",
                    help="with --write, write the published recipes too")
    ap.add_argument("--only", metavar="SLUG", help="one recipe")
    ap.add_argument("--unclaimed", action="store_true",
                    help="list main ingredients in no group, most frequent first")
    args = ap.parse_args(argv)

    if args.unclaimed:
        seen = collections.Counter()
        for root in (*PUBLISHED, DRAFTS):
            for _, _, fm in recipes(root):
                seen.update({str(x) for x in fm.get("main_ingredients") or []
                             if load().unclaimed(x)})
        for name, n in seen.most_common():
            print(f"{n:5} {name}")
        return 0

    for root in (*PUBLISHED, DRAFTS):
        read = differ = written = 0
        for path, text, fm in recipes(root):
            if args.only and path.stem != args.only:
                continue
            read += 1
            groups = groups_for(fm)
            new = rewrite(text, groups)
            if new == text:
                continue
            differ += 1
            if fm.get("star_ingredients") != groups:
                print(f"  {path.relative_to(ROOT)}: {fm.get('star_ingredients')} -> {groups}")
            if args.write and (root == DRAFTS or args.published):
                path.write_text(new, encoding="utf-8")
                written += 1
        print(f"{root.name}: {read} read, {differ} differ, {written} written")
    return 0


if __name__ == "__main__":
    sys.exit(main())
