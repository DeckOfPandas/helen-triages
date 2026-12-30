"""Candidates for the phone layouts in #1637, bundled as one Artifact.

Real built pages, each with a bar at the foot that switches treatments and
moves between pages. The bar is at the foot so that it takes nothing from the
top of the screen, which is what is being judged. Build or serve the site into
the folder given, then:
  python3 scripts/phone_candidates.py tmp/site-5005
Output: tmp/phone/out/<page>.html. Delete this once Helen has chosen.
"""
import os
import sys

import mock_bundle

# file: (built page, stylesheet, question, name in the page row)
PAGES = {
    "index": ("food/recipes/moules-mariniere/index.html", "food.css", "box", "moules"),
    "goose": ("food/recipes/gordons-christmas-five-spice-roast-goose/index.html", "food.css", "box", "goose"),
    "fang": ("cocktails/recipes/cobras-fang/index.html", "cocktails.css", "head", "cobra"),
    "maitai": ("cocktails/recipes/mai-tai-diffords-recipe/index.html", "cocktails.css", "head", "mai tai"),
    "charts": ("food/reference/internal-temperatures/index.html", "food.css", "chart", "charts"),
}
OPTIONS = {
    "box": [("now", "now"), ("a", "A lines"), ("b", "B no lines")],
    "head": [("now", "now"), ("a", "A closer")],
    "chart": [("now", "now"), ("a", "A figure beside name")],
}

CSS = """
@media (max-width: 600px) {
  /* Recipe box: still stacked, the value beside its label. */
  html[data-pick="a"] .recipe-meta, html[data-pick="b"] .recipe-meta { padding: 0.35rem 0; }
  html[data-pick="a"] .recipe-meta li, html[data-pick="b"] .recipe-meta li {
    display: grid; grid-template-columns: 4.6rem minmax(0, 1fr); column-gap: 0.75rem;
    align-items: baseline; padding: 0.5rem 1rem;
  }
  html[data-pick="a"] .recipe-meta li strong, html[data-pick="b"] .recipe-meta li strong { margin: 0; }
  html[data-pick="b"] .recipe-meta { padding: 0.75rem 0; }
  html[data-pick="b"] .recipe-meta li { border-bottom: 0; padding: 0.12rem 1rem; }

  /* Drink head: the layout as it is, with the gaps closed. */
  html[data-pick="a"] .cocktail-tagline { margin: 1.25rem 0 1rem; line-height: 1.4; }
  html[data-pick="a"] .cocktail-meta { row-gap: 0.4rem; }
  html[data-pick="a"] .cocktail-meta > div { gap: 0; }
  html[data-pick="a"] .cocktail-chips { margin-top: 0.25rem; row-gap: 0.1rem; }
  html[data-pick="a"] .cocktail-title-block { margin-bottom: 1.25rem; }
  html[data-pick="a"] .cocktail-controls { gap: 0.8rem; }

  /* Charts: a row with one way of cooking puts its figure on the name's line,
     but not a single-figure or held row, whose words are too long to share it. */
  html[data-question="chart"][data-pick="a"] .tc-lines:not(.tc-lines--solo, :has(.tc-held)) > .tc-line:has(> .tc-word:empty) > .tc-fig {
    margin-top: calc(-0.78rem * 1.3 - 0.15rem); align-self: start;
  }
  html[data-question="chart"][data-pick="a"] .tc-lines--bare > .tc-rested { grid-row: 2 / span 1; }
}

/* The switcher: not part of the site. */
body { padding-bottom: 7.5rem !important; }
.pc-bar {
  position: fixed; left: 0; right: 0; bottom: 0; z-index: 9999; padding: 8px 12px 10px;
  background: #000; border-top: 1px solid #44444a; display: grid; gap: 6px;
  font: 14px/1.2 system-ui, sans-serif; letter-spacing: 0; text-transform: none;
}
.pc-row { display: flex; flex-wrap: wrap; gap: 6px; }
.pc-bar button, .pc-bar a {
  font: inherit; color: #e8e6e2; background: #1c1c20; border: 1px solid #44444a; border-radius: 4px;
  padding: 0 10px; min-height: 40px; display: inline-flex; align-items: center; text-decoration: none; cursor: pointer;
}
.pc-pages a { min-height: 32px; font-size: 12px; padding: 0 8px; }
.pc-bar [aria-pressed="true"], .pc-bar [aria-current="page"] { background: #e8e6e2; color: #000; border-color: #e8e6e2; }
.pc-bar :focus-visible { outline: 2px solid #ff00c8; outline-offset: 1px; }
"""

SWITCHER = """
(function () {
  var root = document.documentElement, key = "phone-candidates-" + root.dataset.question;
  function set(value) {
    root.dataset.pick = value;
    document.querySelectorAll("[data-pc]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.pc === value));
    });
  }
  var saved = null;
  try { saved = localStorage.getItem(key); } catch (e) {}
  set(document.querySelector('[data-pc="' + saved + '"]') ? saved : "now");
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-pc]");
    if (!b) { return; }
    set(b.dataset.pc);
    try { localStorage.setItem(key, b.dataset.pc); } catch (e) {}
  });
})();
"""


def bar(name):
    question = PAGES[name][2]
    picks = "".join(f'<button type="button" data-pc="{v}">{t}</button>' for v, t in OPTIONS[question])
    pages = "".join(
        f'<a href="{n}.html"' + (' aria-current="page"' if n == name else "") + f">{p[3]}</a>"
        for n, p in PAGES.items())
    return (f'<div class="pc-bar" role="toolbar" aria-label="Candidates"><div class="pc-row">{picks}</div>'
            f'<div class="pc-row pc-pages">{pages}</div></div>')


def build(site, out):
    mock_bundle.SITE = os.path.abspath(site)
    os.makedirs(out, exist_ok=True)
    for name, (src, css, question, _) in PAGES.items():
        inner = mock_bundle.bundle(
            src, css, "Phone candidates", extra_style=CSS,
            body_transform=lambda body, n=name: body + bar(n),
            extra_scripts="<script>" + SWITCHER + "</script>")
        mock_bundle.write(os.path.join(out, name + ".html"), (
            f'<!DOCTYPE html>\n<html lang="en" data-question="{question}" data-pick="now">\n<head>\n'
            '<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n'
            "<title>Phone candidates</title>\n"
            '<meta name="claude:search" content="Phone layout candidates for a recipe site: recipe pages, drink '
            'pages and temperature charts, with a bar at the foot to switch between treatments.">\n'
            "</head>\n<body>\n") + inner.replace("<title>Phone candidates</title>\n", "", 1) + "\n</body>\n</html>\n")


if __name__ == "__main__":
    build(sys.argv[1] if len(sys.argv) > 1 else mock_bundle.SITE, os.path.join("tmp", "phone", "out"))
