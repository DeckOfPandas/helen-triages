// One food amount, times a factor (#1005). No DOM.
//
// The arithmetic and the printing for the recipe page's scaler;
// assets/js/recipe-scale.js is the wiring. Loaded as a plain <script>
// attaching to window.HTF, and via require() for tests/js/food-scale.test.js.
//
// Nothing here parses or formats for itself: the parser is shopping-list.js's
// `parseAmount` and the printing is food-shopping-list.js's `totalText`, so a
// scaled amount is written the same way on both pages. Kilograms and litres
// are folded down first, so a kilogram halved prints as grams.
//
// An amount with no count in it ("a few handfuls", "some") comes back
// untouched with `scaled: false`, and the page names it under the control.

(function (root, factory) {
  /* Both dependencies are read at module scope, so the wrong load order fails
     at startup; tests/test_site_config.py guards it in _layouts/recipe.html. */
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory(require('./shopping-list.js'),
                             require('./food-shopping-list.js'));
  } else {
    root.HTF = root.HTF || {};
    root.HTF.foodScale = factory(root.HTF.shoppingList, root.HTF.foodShoppingList);
  }
})(typeof window !== 'undefined' ? window : this, function (shoppingList, foodShoppingList) {
  'use strict';

  var parseAmount = shoppingList.parseAmount;
  var splitParenthetical = shoppingList.splitParenthetical;
  var unitLabel = shoppingList.unitLabel;
  var totalText = foodShoppingList.totalText;
  var parenText = foodShoppingList.parenText;
  // The same unit fold and size words the shopping list applies.
  var CANONICAL = foodShoppingList.CANONICAL;
  var METRIC = foodShoppingList.METRIC;
  var SIZE_UNITS = foodShoppingList.SIZE_UNITS;

  /* With `metric`, imperial measures fold to grams, millilitres and
     centimetres by the shopping list's own table, so the page and the list
     give the same figure. */
  function foldFor(unit, metric) {
    return CANONICAL[unit] || (metric ? METRIC[unit] : undefined);
  }

  /* The imperial weights and volumes that put the IMPERIAL / METRIC switch on
     a recipe (MANUAL §8.2). A cup or an inch alone does not: they are measures a
     British cook does not weigh. */
  var IMPERIAL = { oz: true, lb: true, 'fl oz': true, pint: true };

  function unitOf(amount) {
    var parsed = parseAmount(String(amount === undefined || amount === null ? '' : amount));
    if (!parsed) return null;
    var split = splitParenthetical(parsed.unit);
    return split.lo === undefined ? parsed.unit : split.unit;
  }

  function isImperial(amount) {
    return IMPERIAL[unitOf(amount)] === true;
  }

  /* Whether the metric switch rewrites this amount: its own unit or its
     bracket's is in METRIC. */
  function hasMetric(amount) {
    var unit = unitOf(amount);
    if (unit === null) return false;
    if (METRIC[unit]) return true;
    var parsed = parseAmount(String(amount));
    var split = splitParenthetical(parsed.unit);
    return split.lo !== undefined && !!METRIC[split.unit2];
  }

  /* A measure taken by hand or eye scales to the nearest half, never less
     than a half (#1125): 1 pinch ×3 is 3, ×1.5 is 1½, ×2/3 is ½. Which
     measures is data, passed in as `options.halfStep` (`half_step_measures`
     and `half_step_counts` in _data/food/scaling.yml); this file names none.
     With no list given, such a measure scales like any other count. */
  function halfStep(quantity) {
    return Math.max(0.5, Math.round(quantity * 2) / 2);
  }

  /* The nearest quarter, and never below a quarter, so nothing scales to
     nothing (#1297): 1 sprig ×7/6 is 1¼, and ×1/6 is ¼.
     `quarter_step_measures` in scaling.yml, passed in as
     `options.quarterStep`. */
  function quarterStep(quantity) {
    return Math.max(0.25, Math.round(quantity * 4) / 4);
  }

  function numberText(n) {
    return shoppingList.fractionText(n);
  }

  function escapeRegExp(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function measureWords(measures) {
    return (measures || [])
      .map(function (m) { return String(m).trim().toLowerCase(); })
      .filter(function (m) { return m !== ''; })
      .map(escapeRegExp)
      .join('|');
  }

  /* The measure as a WHOLE WORD, singular or plural, anywhere in a unit:
     `handful`, `handfuls`, `small handful`, `large handful each`, `pinches`.
     `handfulness`, `dashi` and `pinchos` are not caught. */
  function measurePattern(words) {
    return new RegExp('(^|[^a-z])(' + words + ')(?:e?s)?(?![a-z])', 'i');
  }

  /* A numbered amount in a stepped measure: "1 handful", "~2 handfuls",
     "1–2 pinches", "1 large handful each". The number is stepped, and the
     measure word, wherever it sits in the unit, takes the plural of the
     number it ends up beside. Null when the unit holds no such measure. */
  function scaleSteppedMeasure(parsed, factor, words, step) {
    if (!words) return null;
    var pattern = measurePattern(words);
    if (!pattern.test(parsed.unit)) return null;

    var lo = step(parsed.quantity * factor);
    var hi = parsed.max === undefined ? lo : step(parsed.max * factor);
    var unit = parsed.unit.replace(pattern, function (all, before, measure) {
      return before + unitLabel(measure.toLowerCase(), hi);
    });
    var number = hi > lo ? numberText(lo) + '–' + numberText(hi) : numberText(lo);
    return { text: (parsed.approx ? '~' : '') + number + ' ' + unit, scaled: true };
  }

  /* The same measure written with no number: "a handful of fresh parsley".
     `a`, `an`, `one` or nothing before a SINGULAR measure counts as one; a
     digit counts as itself; a size word may sit between and is kept. "a few",
     "some" and a bare plural are not numbers and are left alone. A result
     equal to what was written gives back the recipe's own words untouched.
     `tail` is what must follow the measure: " of " inside an item's text, or
     the end of the string for an amount that is only the measure. */
  var COUNT_OF_ONE = '(?:(an?|one|\\d+)\\s+)?';
  var SIZE_WORD = '((?:small|large|big|good|generous|little)\\s+)?';

  function scaleMeasurePhrase(text, factor, words, tail, step) {
    var written = String(text === undefined || text === null ? '' : text);
    var unmoved = { text: written, scaled: false };
    if (!words || !(factor > 0)) return unmoved;

    var match = new RegExp(
      '^(\\s*)' + COUNT_OF_ONE + SIZE_WORD + '(' + words + ')(e?s)?' +
      '((?:\\s+each)?' + tail + ')', 'i').exec(written);
    if (!match) return unmoved;

    var counted = /^\d+$/.test(match[2] || '');
    if (match[5] && !counted) return unmoved;        // a bare plural is no count

    var base = counted ? parseInt(match[2], 10) : 1;
    var n = (step || halfStep)(base * factor);
    if (n === base) return { text: written, scaled: true };

    return {
      text: match[1] + numberText(n) + ' ' + (match[3] || '') +
        unitLabel(match[4].toLowerCase(), n) + match[6] +
        written.slice(match[0].length),
      scaled: true
    };
  }

  /**
   * A row with no amount: "a handful of parsley" x3 is "3 handfuls of parsley".
   * @param {string} text - the item's text as the page prints it
   * @param {number} factor
   * @param {{halfStep?: string[], quarterStep?: string[]}} [options]
   * @returns {{text: string, scaled: boolean}} `scaled: false` and the text
   *          untouched when it does not open with a countable by-eye measure
   */
  function scaleLeadingMeasure(text, factor, options) {
    return eitherStep(text, factor, options, '\\s+of\\s+');
  }

  /* A measure with no number, in whichever step it takes: each list is tried
     with its own rounding, and a word belongs on one list only. */
  function eitherStep(text, factor, options, tail) {
    var halves = scaleMeasurePhrase(text, factor,
      measureWords(options && options.halfStep), tail, halfStep);
    if (halves.scaled) return halves;
    return scaleMeasurePhrase(text, factor,
      measureWords(options && options.quarterStep), tail, quarterStep);
  }

  /* The bracket that restates an amount, scaled by the same factor:
     "(about 25 g)" x½ is "(about 12.5 g)". A per-item size never scales:
     "1 (about 2 kg each)" x2 is "2 (about 2 kg each)" (DECISIONS §5). */
  function scaledParen(split, factor, metric) {
    var pcanon = foldFor(split.unit2, metric);
    var pf = pcanon ? pcanon.factor : 1;
    var by = split.each ? 1 : factor;
    var paren = {
      unit: pcanon ? pcanon.unit : split.unit2,
      lo: split.lo * by * pf,
      hi: (split.hi === null ? split.lo : split.hi) * by * pf
    };
    if (split.about) paren.about = true;
    if (split.each) paren.each = true;
    return paren;
  }

  /* A count ("2", "1 large", "1 bunch") as opposed to a measure: its bracket
     is a sum of several things once there are several of them. */
  var SPOON = /^(?:tsp|tbsp|cups?)$/;
  function isCount(unit) {
    return !foldFor(unit, true) && !SPOON.test(unit);
  }

  function isOne(parsed) {
    return parsed.quantity === 1 && (parsed.max === undefined || parsed.max === 1);
  }

  /* "2 large (about 800 g total)": a scaled sum says so, where a bare bracket
     would read as the size of one. "each" is said only of more than one:
     "1 (about 2 kg)", "2 (about 2 kg each)" (DECISIONS §5). */
  function markTotal(paren, unit, shownLo, shownHi, factor) {
    if (!paren) return;
    if (paren.each) {
      if (shownLo === 1 && shownHi === 1) paren.each = false;
      return;
    }
    if (factor !== 1 && shownHi > 1 && isCount(unit)) paren.total = true;
  }

  /**
   * @param {string} amount - as the recipe wrote it: "200 g", "30–50 g", "2 large"
   * @param {number} factor - portions wanted over portions the recipe makes
   * @param {{halfStep?: string[], quarterStep?: string[], metric?: boolean}}
   *        [options] - the `half_step_measures` and `quarter_step_measures` of
   *        scaling.yml; `metric` prints imperial measures in metric
   * @returns {{text: string, scaled: boolean}} an amount with no count in it
   *        comes back as written with `scaled: false`
   */
  function scaleAmount(amount, factor, options) {
    var result = scaleWritten(amount, factor, options);
    // An approximate amount is written "about" on a recipe page (DECISIONS §8.2).
    if (result.scaled) result.text = result.text.replace(/^~/, 'about ');
    return result;
  }

  /* A scaled spoon in spoons a drawer holds (DECISIONS §8.2): teaspoons that
     make whole tablespoons say so ("6 tsp" is "2 tbsp"), and a tablespoon
     figure that is neither whole nor a half is whole tablespoons and the
     teaspoons over ("1 tbsp + 1 tsp"), or teaspoons under one tablespoon.
     Null where the amount is not a plain spoon or reads well as it is. */
  function spoonText(total) {
    var halves = function (n) { return Math.abs(n * 2 - Math.round(n * 2)) < 1e-9; };
    var thirds = function (n) { return Math.abs(n / 3 - Math.round(n / 3)) < 1e-9; };
    var as = function (unit, by) {
      return totalText({ unit: unit, lo: total.lo * by, hi: total.hi * by,
        approx: total.approx, paren: total.paren });
    };
    if (total.unit === 'tsp') {
      return total.lo > 3 - 1e-9 && thirds(total.lo) && thirds(total.hi)
        ? as('tbsp', 1 / 3) : null;
    }
    if (total.unit !== 'tbsp' || (halves(total.lo) && halves(total.hi))) return null;
    if (total.lo !== total.hi || total.lo < 1) return as('tsp', 3);
    var whole = Math.floor(total.lo + 1e-9);
    return (total.approx ? '~' : '') + whole + ' tbsp + ' +
      numberText((total.lo - whole) * 3) + ' tsp' +
      (total.paren ? ' ' + parenText(total.paren) : '');
  }

  function scaleWritten(amount, factor, options) {
    var written = String(amount === undefined || amount === null ? '' : amount);
    if (!(factor > 0)) return { text: written, scaled: false };

    /* "6 fl oz plus 1 tbsp" is two amounts, each scaled; "2 tbsp plus extra
       for greasing" is one amount and its words. */
    var plus = /^(.+?)\s+plus\s+(.+)$/i.exec(written);
    if (plus && parseAmount(plus[1]) && parseAmount(plus[2])) {
      return {
        text: scaleWritten(plus[1], factor, options).text + ' plus ' +
          scaleWritten(plus[2], factor, options).text,
        scaled: true
      };
    }

    var words = measureWords(options && options.halfStep);
    var parsed = parseAmount(written);
    if (!parsed) {
      // "pinch", "a handful", "small handful": the measure and nothing else.
      // "a large handful (about 15 g)" is one thing with its size, as "1 (…)" is.
      var worded = splitParenthetical(written);
      if (worded.lo !== undefined) {
        var steppedWord = eitherStep(worded.unit, factor, options, '\\s*$');
        if (!steppedWord.scaled) return { text: written, scaled: false };
        if (factor > 1) worded = Object.assign({}, worded, { each: true });
        steppedWord.text += ' ' + parenText(
          scaledParen(worded, factor, !!(options && options.metric)));
        return steppedWord;
      }
      return eitherStep(written, factor, options, '\\s*$');
    }

    var split = splitParenthetical(parsed.unit);
    var unitWritten = split.lo === undefined ? parsed.unit : split.unit;
    var metric = !!(options && options.metric);
    /* One counted thing's bracket is its size: more of them are that size
       each, "1 (about 2 kg)" x2 is "2 (about 2 kg each)" (DECISIONS §5). */
    if (split.lo !== undefined && factor > 1 && isOne(parsed) && isCount(unitWritten)) {
      split = Object.assign({}, split, { each: true });
    }
    var paren = split.lo === undefined ? null : scaledParen(split, factor, metric);
    markTotal(paren, unitWritten, parsed.quantity * factor,
      (parsed.max === undefined ? parsed.quantity : parsed.max) * factor, factor);

    /* A stepped measure is matched on the unit without its bracket, and the
       bracket is scaled exactly beside it: "1 bunch (25 g)" halves to
       "½ bunch (12.5 g)". */
    var bare = { quantity: parsed.quantity, max: parsed.max,
      approx: parsed.approx, unit: unitWritten };
    var stepped = scaleSteppedMeasure(bare, factor, words, halfStep) ||
      scaleSteppedMeasure(bare, factor,
        measureWords(options && options.quarterStep), quarterStep);
    if (stepped) {
      if (paren) stepped.text += ' ' + parenText(paren);
      return stepped;
    }
    var canon = foldFor(unitWritten, metric);
    var unit = canon ? canon.unit : unitWritten;
    var f = canon ? canon.factor : 1;

    var hiQuantity = parsed.max === undefined ? parsed.quantity : parsed.max;
    var total = {
      unit: unit,
      lo: parsed.quantity * factor * f,
      hi: hiQuantity * factor * f,
      approx: !!parsed.approx,
      paren: paren,
      /* A scaled metric weight or volume rounds to the half gram (DECISIONS
         §8.2); an imperial one shown in metric is a conversion, and whole. */
      half: !METRIC[unitWritten]
    };

    /* `one` says the noun in the ITEM must now be singular: a bare count or
       size word, written for more than one, has come down to exactly one
       ("2 large eggs" halved, "2 (300 g)" mackerel fillets halved). "2 cloves"
       is not this case: its noun is the unit and `totalText` already prints
       "1 clove". */
    var bareCount = unit === '' || SIZE_UNITS[unit] === true;
    var one = bareCount &&
      Math.abs(total.lo - 1) < 1e-9 && Math.abs(total.hi - 1) < 1e-9 &&
      hiQuantity > 1;
    /* `many` is the reverse: a bare count written for one or less ("1 lemon",
       "½ lemon") is now more than one, so the item's noun goes plural. */
    var many = bareCount && hiQuantity <= 1 + 1e-9 && total.hi > 1 + 1e-9;

    var spoons = factor === 1 ? null : spoonText(total);
    return { text: spoons || totalText(total), scaled: true, one: one, many: many };
  }

  /* "1 large egg", not "1 large eggs" (#1286). Makes the item's LEADING NOUN
     singular: the last word before the first comma or bracket. Singulars come
     from the `singulars` map in _data/food/ingredient_words.yml, passed in,
     then shopping-list.js's `foldUnit`. Left as written when it cannot be
     done safely: a head naming two things, a capitalised word, an ending
     `foldUnit` would get wrong (-oes, -ies, -ss, -us, -is) that the map does
     not hold, or no plural to remove. */
  function singularItem(text, singulars) {
    var written = String(text === undefined || text === null ? '' : text);
    var match = /^(\s*)([^,(]*?)(\s*(?:[,(][\s\S]*)?)$/.exec(written);
    if (!match || match[2] === '') return written;
    /* The noun is before any "of", "in", "like" ...: "rashers of streaky
       bacon" is a rasher. The rest of the head is carried along untouched. */
    var cut = /\s(?:of|in|for|with|like|from)\s/i.exec(match[2]);
    var head = cut ? match[2].slice(0, cut.index) : match[2];
    var after = cut ? match[2].slice(cut.index) : '';
    if (/\s(?:or|and)\s|\//i.test(head)) return written;

    var words = head.split(' ');
    var noun = words[words.length - 1];
    if (noun !== noun.toLowerCase() || !/^[a-zà-ÿ'’-]+$/.test(noun)) return written;

    var map = singulars || {};
    var single;
    if (Object.prototype.hasOwnProperty.call(map, noun)) {
      single = String(map[noun]);
    } else if (/(?:oes|ies|ss|us|is)$/.test(noun) || !/s$/.test(noun)) {
      return written;
    } else {
      single = shoppingList.foldUnit(noun);
    }
    if (!single || single === noun) return written;

    words[words.length - 1] = single;
    return match[1] + words.join(' ') + after + match[3];
  }

  /* "2 lemons", not "2 lemon": the item's leading noun goes plural, found as
     `singularItem` finds it. Only a noun on `count_nouns` in
     _data/food/scaling.yml, passed in: a general rule gets "thymes" wrong. */
  function pluralItem(text, countNouns) {
    var written = String(text === undefined || text === null ? '' : text);
    var match = /^(\s*)([^,(]*?)(\s*(?:[,(][\s\S]*)?)$/.exec(written);
    if (!match || match[2] === '') return written;
    var cut = /\s(?:of|in|for|with|like|from)\s/i.exec(match[2]);
    var head = cut ? match[2].slice(0, cut.index) : match[2];
    var after = cut ? match[2].slice(cut.index) : '';
    if (/\s(?:or|and)\s|\//i.test(head)) return written;

    var words = head.split(' ');
    var noun = words[words.length - 1];
    if ((countNouns || []).indexOf(noun) === -1) return written;
    words[words.length - 1] = unitLabel(noun, 2);
    return match[1] + words.join(' ') + after + match[3];
  }

  /* The name on the "(Not scaled: ...)" line (#1125): the ingredient, not the
     recipe's whole sentence about it. Three cuts, in order: a leading measure
     phrase ending in `of` and holding a declared measure (so "cream of
     tartar" is untouched); everything from the first comma or open bracket,
     which is what keeps the comma-joined line unambiguous; a trailing
     instruction from `trailing_phrases` in ingredient_words.yml, passed in.
     A cut that would leave nothing is not made. */
  var QUANTIFIER = '(?:(?:an?|one|two|a\\s+few|few|some|a\\s+couple\\s+of|several)\\s+)?';
  var SIZE = '(?:(?:small|large|big|good|generous|little)\\s+)?';

  function keep(candidate, fallback) {
    var trimmed = candidate.replace(/\s+/g, ' ').trim();
    return trimmed === '' ? fallback : trimmed;
  }

  /**
   * @param {string} text - the ingredient row's text, amount and note removed
   * @param {{halfStep?: string[], quarterStep?: string[], trailing?: string[]}} [options]
   * @returns {string} the ingredient's name, for the note under the control
   */
  function noteName(text, options) {
    var opts = options || {};
    var name = keep(String(text === undefined || text === null ? '' : text), '');

    // Every stepped measure, half or quarter: "a few handfuls of" goes as
    // "a few dashes of" does.
    var words = measureWords((opts.halfStep || []).concat(opts.quarterStep || []));
    if (words) {
      var leading = new RegExp(
        '^' + QUANTIFIER + SIZE + '(?:' + words + ')(?:e?s)?(?:\\s+each)?\\s+of\\s+', 'i');
      name = keep(name.replace(leading, ''), name);
    }

    name = keep(name.split(/[,(]/)[0], name);

    (opts.trailing || []).forEach(function (phrase) {
      var p = String(phrase).trim().toLowerCase();
      if (p === '') return;
      if (name.toLowerCase().slice(-(p.length + 1)) === ' ' + p) {
        name = keep(name.slice(0, name.length - p.length - 1), name);
      }
    });

    return name;
  }

  /* A second measured amount in a line's words moves with the first
     (DECISIONS §8.2): "whole milk mixed with 90 ml water" doubled is "…mixed
     with 180 ml water". Only a spoon, weight or volume straight after "or",
     "plus", "and", "mixed with" or "beaten with", and never a rate ("1 tbsp
     per stick"); every other number in the words ("both zested, 1 juiced",
     "cut into four") is the recipe's to rewrite. */
  var SECOND_AMOUNT = new RegExp(
    '(\\b(?:or|plus|and|mixed with|beaten with)\\s+)' +
    '((?:about\\s+|~)?(?=[\\d¼½¾⅓⅔⅛⅜⅝⅞])[\\d.¼½¾⅓⅔⅛⅜⅝⅞]+' +
    '(?:\\s*[–-]\\s*[\\d.¼½¾⅓⅔⅛⅜⅝⅞]+)?' +
    '\\s*(?:tsp|tbsp|fl oz|kg|ml|cl|oz|lb|g|l)(?![a-z])' +
    '(?:\\s*\\((?:about\\s+)?[\\d.¼½¾⅓⅔⅛⅜⅝⅞]+\\s*(?:g|ml)\\))?)', 'gi');

  /**
   * @param {string} text - an item's words, after its amount
   * @param {number} factor
   * @param {Object} [options] - as `scaleAmount` takes
   * @returns {string} the words with each second amount scaled
   */
  function scaleSecondAmounts(text, factor, options) {
    var written = String(text === undefined || text === null ? '' : text);
    if (!(factor > 0) || factor === 1) return written;
    return written.replace(SECOND_AMOUNT, function (all, lead, amount, at) {
      var clause = written.slice(at + all.length).split(/[,;(]/)[0];
      if (/\bper\b/i.test(clause)) return all;
      var result = scaleAmount(amount, factor, options);
      return lead + (result.scaled ? result.text : amount);
    });
  }

  function onStep(quantity, step) {
    return Math.abs(quantity / step - Math.round(quantity / step)) < 1e-6;
  }

  var PER = /\sper\s/i;
  var SPOON_UNIT = /(?:^|\s)(tsp|tbsp)$/;

  /**
   * Whether an amount at this factor is one a cook can measure (DECISIONS
   * §8.2): a counted thing in quarters, a spoon in eighths of a teaspoon (or
   * under one eighth, a pinch). Grams and millilitres round to the half gram
   * and never refuse; nor does a by-eye measure, which steps for itself, an
   * amount with no count, a rate, a length or an imperial measure.
   * @param {string} amount - as the recipe wrote it
   * @param {number} factor
   * @param {{halfStep?: string[], quarterStep?: string[]}} [options]
   * @returns {boolean}
   */
  function fitsAmount(amount, factor, options) {
    var written = String(amount === undefined || amount === null ? '' : amount);
    var plus = /^(.+?)\s+plus\s+(.+)$/i.exec(written);
    if (plus && parseAmount(plus[1]) && parseAmount(plus[2])) {
      return fitsAmount(plus[1], factor, options) && fitsAmount(plus[2], factor, options);
    }
    var parsed = parseAmount(written);
    if (!parsed || PER.test(' ' + parsed.unit + ' ')) return true;
    var split = splitParenthetical(parsed.unit);
    var unit = split.lo === undefined ? parsed.unit : split.unit;
    var byEye = measureWords(((options && options.halfStep) || [])
      .concat((options && options.quarterStep) || []));
    if (byEye && measurePattern(byEye).test(unit)) return true;

    var spoon = SPOON_UNIT.exec(unit);
    var canon = CANONICAL[unit];
    var ends = [parsed.quantity, parsed.max === undefined ? parsed.quantity : parsed.max];
    return ends.every(function (end) {
      var n = end * factor;
      if (spoon) {
        var tsp = spoon[1] === 'tbsp' ? n * 3 : n;
        return tsp < 0.125 || onStep(tsp, 0.125);
      }
      if (canon || unit === 'g' || unit === 'ml') return true;
      if (METRIC[unit] || /^-|^(?:cm|mm|cups?)$/.test(unit)) return true;
      return onStep(n, 0.25);
    });
  }

  /* The most a box can hold: 99 portions, or 99 times a `makes:` recipe. The
     shopping list stops at the same 99 (assets.js MAX_COUNT); past it a
     typed figure printed amounts like "6.2e+28 kg". */
  var MAX_MULTIPLE = 99;

  /* A MODE is what the wiring asks for; recipe-scale.js holds no arithmetic:
     `base` (factor = value / base), `clamp(n)` (a typed or stepped value made
     into one the box can hold), `step(n, d)` (one press of minus or plus),
     `box(n)` (what the input shows), `word(n)` (what follows it, or null).
     A `makes:` recipe steps in whole recipes (#1286), a typed figure to the
     nearest. Below one only ×½ exists, where the build allows it (`half`,
     _plugins/food_half_recipe.rb). `halves` (`half_steps:`, DECISIONS §8.2)
     steps by half a recipe throughout. */
  function wholeRecipes(base, box, word, half, halves) {
    function multiple(n) {
      var m = n / base;
      if (halves) return Math.min(MAX_MULTIPLE, Math.max(0.5, Math.round(m * 2) / 2));
      if (half && m < 0.75) return 0.5;
      return Math.min(MAX_MULTIPLE, Math.max(1, Math.round(m)));
    }
    return {
      base: base,
      clamp: function (n) { return multiple(n) * base; },
      step: function (n, delta) {
        var m = multiple(n);
        if (halves) return Math.min(MAX_MULTIPLE, Math.max(0.5, m + delta / 2)) * base;
        if (m === 0.5) return (delta > 0 ? 1 : 0.5) * base;
        if (m === 1 && delta < 0) return (half ? 0.5 : 1) * base;
        return (m + delta) * base;
      },
      box: box,
      word: word
    };
  }

  /**
   * The mode for a control that says "portions": a `serves:` recipe, one
   * portion at a time (#1005). A `makes:` recipe always has a `yieldMode`.
   * With `fits`, a count of people whose amounts no cook could measure is
   * never offered (DECISIONS §8.2): minus and plus skip to the next count
   * that fits, and a typed figure goes to the nearest. The recipe's own
   * count always fits.
   * @param {number} base - how many the recipe feeds
   * @param {function(number): boolean} [fits] - asked with a factor
   */
  function portionsMode(base, fits) {
    var box = function (n) { return String(n); };
    var word = function () { return null; };       // the markup's word stands
    var ok = function (n) { return n === base || !fits || fits(n / base); };
    return {
      base: base,
      clamp: function (n) {
        var wanted = Math.min(MAX_MULTIPLE, Math.max(1, Math.round(n)));
        for (var d = 0; d < MAX_MULTIPLE; d += 1) {
          if (wanted - d >= 1 && ok(wanted - d)) return wanted - d;
          if (wanted + d <= MAX_MULTIPLE && ok(wanted + d)) return wanted + d;
        }
        return base;
      },
      step: function (n, delta) {
        for (var m = n + delta; m >= 1 && m <= MAX_MULTIPLE; m += delta) {
          if (ok(m)) return m;
        }
        return n;
      },
      box: box,
      word: word
    };
  }

  /* A figure on a half is shown as a range of one: 5.5 reads "5–6". The
     ingredients scale by the whole multiple, so the half never reaches them.
     _plugins/food_yield.rb applies the same rule to the page as built. Half of
     one is "½": only a `halvable_yields` thing (scaling.yml), "½ batch", gets
     there. */
  function yieldBox(value) {
    if (value === Math.floor(value)) return String(value);
    if (value === 0.5) return '½';
    return Math.floor(value) + '–' + Math.ceil(value);
  }

  function replaceLast(text, change) {
    var words = String(text).split(' ');
    words[words.length - 1] = change(words[words.length - 1]);
    return words.join(' ');
  }

  /* The thing made, agreeing with the number beside it: a line written for
     one takes a plural at two; one written for several loses it only at
     exactly one. The noun is the last word of the stem. `invariable` is for
     "dozen mince pies", where the dozen is counted. `× ` goes in front of a
     thing that opens with a digit: "2 × 8-inch cakes". */
  function thingText(spec, value) {
    var stem = String(spec.stem || '');
    if (!spec.invariable && spec.singular && value > 1) {
      stem = replaceLast(stem, function (w) { return unitLabel(w, 2); });
    } else if (!spec.invariable && !spec.singular && value === 1) {
      stem = replaceLast(stem, function (w) { return shoppingList.foldUnit(w); });
    }
    return (spec.times ? '× ' : '') + stem + String(spec.rest || '') + alsoText(spec, value);
  }

  /* "1 batch, about 100 g": the measure after the thing moves with the count,
     so two batches read "2 batches, about 200 g". `spec.also` is
     _plugins/food_yield.rb's; absent, this adds nothing. */
  function alsoText(spec, value) {
    var also = spec.also;
    if (!also || !(Number(also.base) > 0)) return '';
    var n = Number(also.base) * value / Number(spec.base);
    var unit = shoppingList.foldUnit(String(also.unit || ''));
    return ', ' + (also.prefix ? also.prefix + ' ' : '') + yieldBox(n) + ' ' + unitLabel(unit, n);
  }

  /**
   * The scaler's mode for a recipe whose `makes:` line opens with a count.
   *
   * @param {Object} spec - `page.made`, as _plugins/food_yield.rb wrote it
   * @param {boolean} [half] - the build's verdict that x½ is offered
   * @param {boolean} [halves] - the recipe steps by halves throughout
   * @returns {Object|null} a mode (see above), or null for a spec it cannot use
   */
  function yieldMode(spec, half, halves) {
    if (!spec || !(Number(spec.base) > 0)) return null;
    var base = Number(spec.base);

    // A measure: 950 ml for one recipe is 1900 ml for two.
    if (spec.kind === 'measure') {
      var unit = shoppingList.foldUnit(String(spec.unit || ''));
      /* Half of an odd measure is shown as a range of one, like a count:
         125 ml halved reads "62–63 ml". A measure written with a decimal
         ("1.5 l") keeps decimals: 0.75, 2.25. */
      var measureBox = base === Math.floor(base) ? yieldBox
        : function (n) { return String(Math.round(n * 100) / 100); };
      return wholeRecipes(base, measureBox,
        function (n) { return unitLabel(unit, n); }, half, halves);
    }

    // A count. The `+` of "64+" travels with the figure.
    var more = spec.plus ? '+' : '';
    return wholeRecipes(base,
      function (n) { return yieldBox(n) + more; },
      function (n) { return thingText(spec, n); }, half, halves);
  }

  return {
    scaleAmount: scaleAmount,
    fitsAmount: fitsAmount,
    scaleSecondAmounts: scaleSecondAmounts,
    isImperial: isImperial,
    hasMetric: hasMetric,
    scaleLeadingMeasure: scaleLeadingMeasure,
    noteName: noteName,
    singularItem: singularItem,
    pluralItem: pluralItem,
    halfStep: halfStep,
    quarterStep: quarterStep,
    portionsMode: portionsMode,
    yieldMode: yieldMode,
    yieldBox: yieldBox
  };
});
