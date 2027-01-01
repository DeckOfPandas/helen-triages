// decorations.js
// Hand-drawn SVG decoration: every slot on the site, in one place.
//
//   .highlighter-slot          scratchy highlighter behind ingredient amounts
//   .tape-bg                   masking tape behind the site logo
//   [data-card-tape]           masking tape behind a cocktail card's title
//   .site-footer-hearts        footer hearts
//   .annotation-mark           hand-drawn arrows beside a note
//   .tag-shape                 torn-tape shape behind a tag pill/filter button
//
// Base URL, fetching, caching and error reporting all live in assets.js,
// which must be loaded first.

(function () {

  var HTF = window.HTF;

  // --- Highlighters ----------------------------------------------------------
  // A plain slot takes the next of shapes 2–12 and their flips, shuffled once
  // per page load, stretched whole. A slot with `data-highlighter-key` (a
  // name a script draws) takes its shape and how it sits from the key, so a
  // re-draw changes nothing, and holds the shape's two ends at their drawn
  // proportions while only the middle stretches.
  var plainShapes = [];
  for (var n = 2; n <= 12; n++) {
    plainShapes.push('highlighter-' + n);
    plainShapes.push('highlighter-' + n + '-flip');
  }
  var nextPlainShape = HTF.makeShuffledPicker(plainShapes);

  // Every drawing but 4 and 7, whose middles thin to a waist once stretched.
  var HELD_SHAPES = [
    'highlighter-1', 'highlighter-1-flip', 'highlighter-2', 'highlighter-2-flip',
    'highlighter-3', 'highlighter-3-flip', 'highlighter-5', 'highlighter-5-flip',
    'highlighter-6', 'highlighter-6-flip', 'highlighter-8', 'highlighter-8-flip',
    'highlighter-9', 'highlighter-9-flip', 'highlighter-10', 'highlighter-10-flip',
    'highlighter-11', 'highlighter-11-flip', 'highlighter-12', 'highlighter-12-flip',
    'highlighter-13'
  ];
  // The share of a drawing's width each held end takes.
  var HELD_END = 0.14;

  // Texture is randomised once per page so the whole page agrees with itself.
  var textures = [
    { baseFrequency: '0.015 0.05', alphaRow: '0.4 0.4 0.4 0 0.25' },
    { baseFrequency: '0.02 0.06',  alphaRow: '0.3 0.3 0.3 0 0.45' }
  ];
  var tex  = textures[Math.floor(Math.random() * textures.length)];
  var seed = Math.floor(Math.random() * 1000);

  function applyTexture(svg) {
    return svg
      .replace(/baseFrequency="[^"]*"/, 'baseFrequency="' + tex.baseFrequency + '"')
      .replace(/seed="\d+"/, 'seed="' + seed + '"')
      .replace(/0\.4 0\.4 0\.4 0 0\.25|0\.3 0\.3 0\.3 0 0\.45/, tex.alphaRow);
  }

  // A number from 0 up to 1 that a key and a name always give (FNV-1a).
  function fromKey(key, name) {
    var text = key + '|' + name;
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) / 4294967296;
  }

  function between(key, name, low, high) {
    return low + fromKey(key, name) * (high - low);
  }

  // How a keyed stroke sits, in px: how far it runs past each end, a nudge up
  // or down, and a tilt given as the rise across its length.
  function sitting(key) {
    return {
      left: Math.round(between(key, 'left', 2, 9)),
      right: Math.round(between(key, 'right', 2, 10)),
      nudge: Math.round(between(key, 'nudge', -1.5, 1.5) * 2) / 2,
      rise: between(key, 'rise', -3, 3)
    };
  }

  // The drawing cut in three at HELD_END from each side: the ends keep their
  // drawn proportions at the slot's height, the middle takes what is left.
  function heldHtml(svg, width, height) {
    var box = /viewBox="([^"]+)"/.exec(svg)[1].trim().split(/\s+/).map(Number);
    var inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
    var end = box[2] * HELD_END;
    var endPx = Math.min(Math.round(end * height / box[3]), Math.floor(width * 0.3));
    function part(x, w, more) {
      return '<svg aria-hidden="true" preserveAspectRatio="none" viewBox="' + [x, box[1], w, box[3]].join(' ') +
        '" xmlns="http://www.w3.org/2000/svg"' + more + '>' + inner + '</svg>';
    }
    return part(box[0], end, ' width="' + endPx + '"') +
      part(box[0] + end, box[2] - 2 * end, ' class="highlighter-middle"') +
      part(box[0] + box[2] - end, end, ' width="' + endPx + '"');
  }

  function fillHeld(slot, key) {
    var sit = sitting(key);
    slot.classList.add('is-held');
    slot.style.setProperty('--highlighter-left', sit.left + 'px');
    slot.style.setProperty('--highlighter-right', sit.right + 'px');
    slot.style.setProperty('--highlighter-nudge', sit.nudge + 'px');
    var name = HELD_SHAPES[Math.floor(fromKey(key, 'shape') * HELD_SHAPES.length)];
    var url = HTF.siteAsset('/highlighters/' + name + '.svg');
    if (!url) return;
    HTF.fetchSvg(url, function (svg) {
      var size = slot.getBoundingClientRect();
      if (!size.width) return;
      var tilt = Math.atan2(sit.rise, size.width) * 180 / Math.PI;
      slot.style.setProperty('--highlighter-tilt', tilt.toFixed(3) + 'deg');
      slot.setAttribute('data-highlighter-shape', name);
      slot.innerHTML = heldHtml(applyTexture(svg), size.width, size.height);
    });
  }

  function highlighters(root) {
    var slots = (root || document).querySelectorAll('.highlighter-slot');
    Array.prototype.forEach.call(slots, function (slot) {
      if (slot.highlighterAsked) return;
      slot.highlighterAsked = true;
      var key = slot.getAttribute('data-highlighter-key');
      if (key) { fillHeld(slot, key); return; }
      var url = HTF.siteAsset('/highlighters/' + nextPlainShape() + '.svg');
      if (url) HTF.fetchSvg(url, function (svg) { slot.innerHTML = applyTexture(svg); });
    });
  }

  // One keyed stroke per line of a name a script draws. `el` holds only the
  // name's text; called again, after a resize, it measures the lines afresh.
  function highlightLines(el, key) {
    var text = el.getAttribute('data-highlight-text');
    if (text === null) {
      text = el.textContent;
      el.setAttribute('data-highlight-text', text);
    }
    var tokens = text.match(/\s+|[^\s-]*-+|[^\s-]+/g) || [];
    el.textContent = '';
    var spans = tokens.map(function (token) {
      var span = document.createElement('span');
      span.textContent = token;
      el.appendChild(span);
      return span;
    });
    var lines = [];
    var top = null;
    spans.forEach(function (span, i) {
      if (!tokens[i].trim()) {
        if (lines.length) lines[lines.length - 1] += tokens[i];
        return;
      }
      var here = span.getBoundingClientRect().top;
      if (top === null || Math.abs(here - top) > 2) lines.push('');
      top = here;
      lines[lines.length - 1] += tokens[i];
    });
    el.textContent = '';
    lines.forEach(function (line, i) {
      var box = document.createElement('span');
      box.className = 'highlighted';
      var slot = document.createElement('span');
      slot.className = 'highlighter-slot';
      slot.setAttribute('aria-hidden', 'true');
      slot.setAttribute('data-highlighter-key', key + ':' + i);
      box.appendChild(slot);
      box.appendChild(document.createTextNode(line.replace(/\s+$/, '')));
      el.appendChild(box);
      if (/\s$/.test(line)) el.appendChild(document.createTextNode(' '));
    });
    highlighters(el);
  }

  // Exposed for a script that draws its own slots after this file's one pass
  // (shortlists-page.js, a cooked row's name). Safe to call repeatedly: a
  // slot already asked for is left alone, and fetchSvg caches by URL.
  HTF.highlighters = highlighters;
  HTF.highlightLines = highlightLines;

  // --- Masking tape behind the wordmark --------------------------------------
  // Header chrome: one set of files for the whole repo (assets/img/chrome/tape/,
  // #223). How many there are comes from `tape_count` in _data/chrome.yml, via
  // the slot's data-tape-count.
  //
  // Both injected attributes are required. The tape files carry width="100%"
  // and no height, so without height="100%" the element keeps its intrinsic
  // ratio and letterboxes: a narrow tape draws shorter than its box.
  var TAPE_ATTRS = '<svg preserveAspectRatio="none" height="100%"';

  // `<svg` followed by whitespace OR `>`: two exporters are in use, and a
  // literal '<svg ' silently no-ops on the other kind, because a failed
  // String.replace returns its input.
  var TAPE_OPEN = /<svg(?=[\s>])/;

  // Null is the decision, not a placeholder: a fresh pick on every load
  // (#779). An integer here is all that "fixed" would need.
  var FIXED_TAPE_INDEX = null;

  function tape() {
    var slot = document.querySelector('.tape-bg');
    if (!slot) return;

    var count = parseInt(slot.getAttribute('data-tape-count'), 10);
    if (!count) return;

    var n = FIXED_TAPE_INDEX || (Math.floor(Math.random() * count) + 1);
    var url = HTF.chromeAsset('/tape/tape-' + n + '.svg');
    HTF.fetchSvg(url, function (svg) {
      slot.innerHTML = svg.replace(TAPE_OPEN, TAPE_ATTRS);
    });
  }

  // --- Card titles on tape (#469) --------------------------------------------
  // Random per slot per load, like the wordmark (#779). The value of
  // `data-card-tape` is not read here; universe.js selects the slots by the
  // attribute. The count comes from the header's own slot, so one place knows
  // how many tape files exist.
  function cardTapes() {
    var slots = document.querySelectorAll('[data-card-tape]');
    if (!slots.length) return;

    var header = document.querySelector('.tape-bg');
    var count = header ? parseInt(header.getAttribute('data-tape-count'), 10) : 0;
    if (!count) return;

    Array.prototype.forEach.call(slots, function (slot) {
      var n = Math.floor(Math.random() * count) + 1;
      HTF.fetchSvg(HTF.chromeAsset('/tape/tape-' + n + '.svg'), function (svg) {
        slot.innerHTML = svg.replace(TAPE_OPEN, TAPE_ATTRS);
      });
    });
  }

  // --- Centre the capitals on the band ---------------------------------------
  // CSS centres the line BOX; where the capitals sit inside it is a fact about
  // the face, and Canvas TextMetrics is the only thing here that knows it.
  // Must run after document.fonts.ready: measured earlier, it measures the
  // fallback face and bakes in a wrong nudge for the life of the page.
  function centreTapeCaps() {
    var probe = document.querySelector('.drink-card-tape-word');
    if (!probe || !window.CanvasRenderingContext2D) return;

    var cs = window.getComputedStyle(probe);
    var size = parseFloat(cs.fontSize);
    var ctx = document.createElement('canvas').getContext('2d');
    ctx.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;

    var m = ctx.measureText('H');
    var ascent = m.fontBoundingBoxAscent;
    var descent = m.fontBoundingBoxDescent;
    var capAscent = m.actualBoundingBoxAscent;
    // Older engines report none of these. Unset, the property falls back to a
    // translateY of 0: box-centred, close, and never broken.
    if (!ascent || !descent || !capAscent) return;

    var baseline = (size - (ascent + descent)) / 2 + ascent;
    var nudge = size / 2 - (baseline - capAscent / 2);
    document.documentElement.style.setProperty('--tape-text-nudge', nudge.toFixed(2) + 'px');
  }

  // --- Footer decoration -----------------------------------------------------
  // One footer for the whole repo, so one graphic, named here. It takes its
  // colour from `currentColor`, set on .site-footer-hearts in the stylesheet.
  function footerDecoration() {
    var slot = document.querySelector('.site-footer-hearts');
    if (!slot) return;

    var url = HTF.chromeAsset('/hearts/site-footer-hearts.svg');
    HTF.fetchSvg(url, function (svg) { slot.innerHTML = svg; });
  }

  // --- Annotation marks ------------------------------------------------------
  // A small hand-drawn arrow beside each ingredient or step note, each kind
  // dealt from its own shuffled pool: no repeats until the pool is used up.
  function annotationMarks() {
    var slots = document.querySelectorAll('.annotation-mark');
    if (!slots.length) return;

    var nextStepArrow = HTF.makeShuffledPicker([
      '/doodles/arrow-annotation-1.svg',
      '/doodles/arrow-annotation-2.svg',
      '/doodles/arrow-annotation-3.svg'
    ]);
    var nextIngredientArrow = HTF.makeShuffledPicker([
      '/doodles/arrow-horizontal-1.svg',
      '/doodles/arrow-horizontal-2.svg',
      '/doodles/arrow-horizontal-3.svg',
      '/doodles/arrow-horizontal-4.svg'
    ]);

    slots.forEach(function (slot) {
      var isIngredient = !!slot.closest('.ingredient-annotation');
      var url = HTF.siteAsset(isIngredient ? nextIngredientArrow() : nextStepArrow());
      if (!url) return;
      HTF.fetchSvg(url, function (svg) { slot.innerHTML = svg; });
    });
  }

  // --- Tag shapes ------------------------------------------------------------
  // The torn-tape background behind a pill or a filter button (#1219).
  // Assigned by a hash of the tag's own text, never randomly or by position:
  // a tag must wear the same shape in the filter section and in the list.
  // CHOSEN overrides the hash for a tag Helen picked a shape for by looking,
  // keyed by its text so every copy of the tag agrees (#1369). A host's
  // `data-tag-shape` overrides both, for a candidates page.
  function tagShapes() {
    var slots = document.querySelectorAll('.tag-shape');
    if (!slots.length) return;

    // No mirror images, because a row mixing both disagrees about which end
    // is torn; shape 4 keeps its flip (torn at both ends). Shape 8 is out as
    // too diagonal, and shape 9 is for short text only: its diagonal turns
    // near-vertical on a narrow pill.
    var SHORT_TEXT_MAX = 6;
    var POOL = [
      'tag-shape-1', 'tag-shape-2', 'tag-shape-3',
      'tag-shape-4', 'tag-shape-4-flip',
      'tag-shape-5', 'tag-shape-6', 'tag-shape-7', 'tag-shape-9'
    ];

    // The text as the hash reads it: trimmed and lowercased. Values are POOL's.
    var CHOSEN = {
      'i’m open to chaos': 'tag-shape-6',
      'strong brown drink': 'tag-shape-7'
    };

    function pickShape(text) {
      var pool = POOL;
      if (text.length <= SHORT_TEXT_MAX) {
        pool = pool.filter(function (name) { return name.indexOf('tag-shape-9') !== 0; });
      }
      var hash = 0;
      for (var i = 0; i < text.length; i++) {
        hash = (hash * 31 + text.charCodeAt(i)) | 0;
      }
      return pool[Math.abs(hash) % pool.length];
    }

    // A title hit is whatever substring is currently typed, so it has no
    // stable identity to hash. One fixed shape, chosen for its jagged end.
    var TITLE_HIT_SHAPE = 'tag-shape-6';

    slots.forEach(function (slot) {
      // Every element that can hold a .tag-shape slot must be in this list. A
      // host missing from it makes `host` null and the slot is silently
      // skipped: no shape fetched, no fill shown.
      var host = slot.closest('.badge, .btn-tag, .btn-star, .btn-month, .ingredient-pill, .title-hit, .btn-chaos, .btn-mood, .btn-pool');
      var text = (host ? host.textContent : '').trim().toLowerCase();
      if (!text) return;

      // This runs again whenever a script adds a slot, so a slot is restyled
      // from scratch each time rather than keeping an earlier pass's class.
      slot.classList.remove('tag-shape--stretch');

      var shape;
      if (host.classList.contains('title-hit')) {
        shape = TITLE_HIT_SHAPE;
      } else {
        shape = host.getAttribute('data-tag-shape') || CHOSEN[text] || pickShape(text);
        // tag-shape-2's torn top-left corner draws the eye on a wide pill, so
        // long text on it is marked for extra stretch. Short text must never
        // get the class.
        if (shape === 'tag-shape-2' && text.length > SHORT_TEXT_MAX) {
          slot.classList.add('tag-shape--stretch');
        }
      }

      // chromeAsset, not siteAsset: both sites' chips wear these (#1219), and
      // tests/test_site_config.py pins this exact call.
      var url = HTF.chromeAsset('/tag-shapes/' + shape + '.svg');
      HTF.fetchSvg(url, function (svg) { slot.innerHTML = svg; });
    });
  }

  // Exposed so a script that builds a .tag-shape slot after this file's one
  // pass (filters.js, for the active ingredient-search tag) can ask for
  // another. Safe to call repeatedly: fetchSvg caches by URL.
  HTF.tagShapes = tagShapes;

  highlighters();
  tape();
  cardTapes();
  footerDecoration();
  annotationMarks();
  tagShapes();

  // After the fonts, not with the rest: this one measures a typeface. Guarded
  // because document.fonts is absent in older engines.
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(centreTapeCaps);
  } else {
    centreTapeCaps();
  }

})();
