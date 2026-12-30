// food-scale.js: one food amount at a factor (#1005). Run from the repo root
// with `node --test`.
//
// The module prints through the shopping list's formatter (#801): grams to the
// gram, spoons in cook's fractions, ranges carried at both ends, the bracket
// scaled with its number. Its own rules are at the edges: an amount with no
// number comes back as written and says so, and a kilogram halved comes back as
// grams.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const foodScale = require('../../assets/js/food-scale.js');
const { scaleAmount } = foodScale;

function at(amount, factor, options) {
  return scaleAmount(amount, factor, options).text;
}

test('grams scale to the half gram, never coarser', () => {
  assert.strictEqual(at('200 g', 2), '400 g');
  assert.strictEqual(at('200 g', 2 / 3), '133.5 g');
  assert.strictEqual(at('200 g', 0.5), '100 g');
});

test('a kilogram halved is grams, and a kilogram kept is a kilogram', () => {
  assert.strictEqual(at('1.2 kg', 2), '2.4 kg');
  assert.strictEqual(at('1.2 kg', 0.5), '600 g');
  assert.strictEqual(at('600 g', 2), '1.2 kg');
});

test('spoons and counts print in cook\'s fractions', () => {
  assert.strictEqual(at('½ tsp', 2), '1 tsp');
  assert.strictEqual(at('½ tsp', 3), '1½ tsp');
  assert.strictEqual(at('1 tbsp', 2 / 3), '2 tsp');
  assert.strictEqual(at('2', 1.5), '3');
});

test('"2 large" scales -- Helen: "Things like 2 large can scale, surely"', () => {
  assert.strictEqual(at('2 large', 2), '4 large');
  assert.strictEqual(at('1 large', 3), '3 large');
});

test('a range is carried at both ends', () => {
  assert.strictEqual(at('30–50 g', 2), '60–100 g');
});

test('an approximate amount scales, and is written "about" however the recipe wrote it', () => {
  assert.strictEqual(at('~2 tbsp', 2), 'about 4 tbsp');
  assert.strictEqual(at('approx 8 oz', 2), 'about 16 oz');
  // #1617: "about" was not read as an amount, so these never scaled.
  assert.strictEqual(at('about 100 g', 2), 'about 200 g');
  assert.strictEqual(at('about 8 (2 g)', 2), 'about 16 (4 g total)');
  assert.strictEqual(at('about 3 (0.3 g)', 2), 'about 6 (0.6 g total)');
});

test('#1617: an ounce in halves and quarters is a fraction, anything else one decimal', () => {
  assert.strictEqual(at('½ oz', 3), '1½ oz');
  assert.strictEqual(at('1½ oz', 3), '4½ oz');
  assert.strictEqual(at('2½ oz', 0.5), '1¼ oz');
  assert.strictEqual(at('1 oz', 1 / 3), '0.3 oz');
});

test('#1617: scaled grams and millilitres round to the half, and to a decimal under ten', () => {
  assert.strictEqual(at('125 g', 2.5), '312.5 g');
  assert.strictEqual(at('100 g', 7 / 6), '116.5 g');
  assert.strictEqual(at('200 ml', 2 / 3), '133.5 ml');
  assert.strictEqual(at('1 kg', 7 / 6), '1.167 kg');
  assert.strictEqual(at('15 g', 0.5), '7.5 g');
  assert.strictEqual(at('3 g', 1.25), '3.8 g');
  // An imperial weight shown in metric is a conversion, and whole.
  assert.strictEqual(at('4 oz', 1, { metric: true }), '113 g');
  // A bracket is an estimate, and whole from ten up.
  assert.strictEqual(at('2 (about 25 g)', 0.5), '1 (about 13 g)');
});

test('#1617: scaled teaspoons that make whole tablespoons say so', () => {
  assert.strictEqual(at('3 tsp', 2), '2 tbsp');
  assert.strictEqual(at('8 tsp (40 ml)', 3), '8 tbsp (120 ml)');
  assert.strictEqual(at('2 tsp', 2), '4 tsp');
  assert.strictEqual(at('1 tsp', 3), '1 tbsp');
  // The recipe's own words are never rewritten.
  assert.strictEqual(at('6 tsp', 1, { metric: true }), '6 tsp');
  // How full the spoon is belongs to the recipe's spoon.
  assert.strictEqual(at('3 heaped tsp', 2), '6 heaped tsp');
});

test('a scaled tablespoon is never a third: whole tablespoons and the teaspoons over', () => {
  assert.strictEqual(at('1 tbsp', 4 / 3), '1 tbsp + 1 tsp');
  assert.strictEqual(at('2 tbsp', 5 / 4), '2½ tbsp');
  assert.strictEqual(at('1 tbsp', 1.25), '1 tbsp + ¾ tsp');
  assert.strictEqual(at('1 tbsp', 0.25), '¾ tsp');
  assert.strictEqual(at('1–2 tbsp', 4 / 3), '4–8 tsp');
  assert.strictEqual(at('~1 tbsp (15 g)', 4 / 3), 'about 1 tbsp + 1 tsp (20 g)');
});

test('#1617: "plus" in an amount is two amounts, and both scale', () => {
  assert.strictEqual(at('6 fl oz plus 1 tbsp', 2), '12 fl oz plus 2 tbsp');
  assert.strictEqual(at('2 tbsp plus 2 tsp', 3), '6 tbsp plus 2 tbsp');
  assert.strictEqual(at('2 tbsp plus extra for greasing', 2), '4 tbsp plus extra for greasing');
});

test('#1617: a bracket of a measure and words keeps its words and rounds as a measure', () => {
  assert.strictEqual(at('2 tbsp (about 25 g unpeeled)', 7 / 6),
    '2 tbsp + 1 tsp (about 29 g unpeeled)');
  assert.strictEqual(at('2 tbsp (about 25 g unpeeled)', 2), '4 tbsp (about 50 g unpeeled)');
});

test('#1617: a joined length is one piece, longer', () => {
  assert.strictEqual(at('2.5-cm piece', 2), '5-cm piece');
  assert.strictEqual(at('2.5-cm piece', 1.25), '3⅛-cm piece');
  assert.strictEqual(at('2 cm piece', 2), '4 cm piece');
});

test('a bracket that restates the quantity scales with it', () => {
  assert.strictEqual(at('1 tbsp (6 g)', 2), '2 tbsp (12 g)');
});

test('a compound unit keeps its plural', () => {
  assert.strictEqual(at('2 x 400 g cans', 2), '4 x 400 g cans');
  assert.strictEqual(at('3 cloves', 1 / 3), '1 clove');
});

test('an amount with no number comes back as written, and says so', () => {
  // The note under the control is built from this.
  const r = scaleAmount('a few handfuls', 2);
  assert.strictEqual(r.text, 'a few handfuls');
  assert.strictEqual(r.scaled, false);
  assert.strictEqual(scaleAmount('some', 0.5).scaled, false);
  assert.strictEqual(scaleAmount('', 2).text, '');
});

// --- #1125: a measure taken by hand scales in steps ----------------------------
// The step lists are read from _data/food/scaling.yml, not restated here, so a
// word taken out of the file fails these by name. The file is a flat YAML list
// and node has no YAML parser; the reader below takes the `  - word` lines
// under the one key and nothing cleverer.
const fs = require('node:fs');
const path = require('node:path');

function yamlList(file, key) {
  const lines = fs.readFileSync(
    path.join(__dirname, '..', '..', '_data', 'food', file), 'utf8').split('\n');
  const start = lines.indexOf(key + ':');
  assert.notStrictEqual(start, -1, `${file} has no top-level ${key}: key`);
  const out = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line) && !line.startsWith('#')) break;
    const item = /^\s+-\s+(.+?)\s*$/.exec(line);
    if (item) out.push(item[1]);
  }
  return out;
}

const WORDS = {
  // Both half-step lists as one, which is how _layouts/recipe.html joins them.
  halfStep: yamlList('scaling.yml', 'half_step_measures')
    .concat(yamlList('scaling.yml', 'half_step_counts')),
  quarterStep: yamlList('scaling.yml', 'quarter_step_measures'),
  trailing: yamlList('ingredient_words.yml', 'trailing_phrases')
};

test('the two word lists were actually read', () => {
  assert.ok(WORDS.halfStep.includes('pinch'), WORDS.halfStep.join());
  assert.ok(WORDS.quarterStep.includes('handful'), WORDS.quarterStep.join());
  assert.ok(WORDS.trailing.includes('to taste'), WORDS.trailing.join());
});

test('three orders of a handful is three handfuls -- Helen\'s own example', () => {
  const r = scaleAmount('1 handful', 3, WORDS);
  assert.strictEqual(r.text, '3 handfuls');
  assert.strictEqual(r.scaled, true);
});

test('a handful never prints a decimal -- 1.17 handfuls is "obvious nonsense"', () => {
  // Seven portions of a recipe for six (#1125). A handful steps in quarters, so
  // it reads 1¼: the figure the shopping list's bracket quotes.
  const r = scaleAmount('1 handful', 7 / 6, WORDS);
  assert.strictEqual(r.text, '1¼ handfuls');
  assert.strictEqual(r.scaled, true);
});

test('THE ROUNDING, HANDFULS: the nearest quarter, and never less than a quarter', () => {
  // `quarterStep` in food-scale.js decides this; this test changes with it.
  assert.strictEqual(at('1 handful', 1.5, WORDS), '1½ handfuls');
  assert.strictEqual(at('1 handful', 7 / 6, WORDS), '1¼ handfuls');
  assert.strictEqual(at('1 handful', 4 / 3, WORDS), '1¼ handfuls');
  assert.strictEqual(at('1 handful', 1.1, WORDS), '1 handful');
  assert.strictEqual(at('2 handfuls', 2 / 3, WORDS), '1¼ handfuls');
  assert.strictEqual(at('2 handfuls', 7 / 6, WORDS), '2¼ handfuls');
  assert.strictEqual(at('2 handfuls', 1.05, WORDS), '2 handfuls');
  assert.strictEqual(at('1 handful', 2 / 3, WORDS), '¾ handful');
  assert.strictEqual(at('1 handful', 1 / 12, WORDS), '¼ handful');
  assert.strictEqual(foodScale.quarterStep(1.17), 1.25);
  assert.strictEqual(foodScale.quarterStep(0.1), 0.25);
});

test('THE ROUNDING, PINCHES AND THE REST: the nearest half, and never less than a half', () => {
  // pinch, dash, splash and knob; `halfStep` is the one function that decides
  // it.
  assert.strictEqual(at('1 pinch', 1.5, WORDS), '1½ pinches');
  assert.strictEqual(at('1 pinch', 7 / 6, WORDS), '1 pinch');
  assert.strictEqual(at('1 pinch', 4 / 3, WORDS), '1½ pinches');
  assert.strictEqual(at('2 dashes', 7 / 6, WORDS), '2½ dashes');
  // Two thirds is nearer a half than one; a twelfth still leaves a half.
  assert.strictEqual(at('1 knob', 2 / 3, WORDS), '½ knob');
  assert.strictEqual(at('1 splash', 1 / 12, WORDS), '½ splash');
  assert.strictEqual(foodScale.halfStep(1.17), 1);
  assert.strictEqual(foodScale.halfStep(0.1), 0.5);
  assert.strictEqual(foodScale.halfStep(1.25), 1.5);
});

test('THE PLURAL: singular at one or less, plural above one', () => {
  // shopping-list.js's `unitLabel` decides it, for every unit at once,
  // stepped or not. DECISIONS §5.
  assert.strictEqual(at('1 pat', 0.5, WORDS), '½ pat');
  assert.strictEqual(at('1 pat', 1.5, WORDS), '1½ pats');
  assert.strictEqual(at('1 handful', 0.5, WORDS), '½ handful');
  assert.strictEqual(at('1 handful', 1.5, WORDS), '1½ handfuls');
  assert.strictEqual(at('1 pinch', 0.5, WORDS), '½ pinch');
  assert.strictEqual(at('1 bunch', 0.5, WORDS), '½ bunch');
  assert.strictEqual(at('2 handfuls', 0.5, WORDS), '1 handful');
});

test('every way the collection writes a hand measure scales, plural and all', () => {
  // Each of these is a real `amount:` in _food_recipes/ or _food_drafts/.
  const cases = {
    '1 handful': '3 handfuls',
    '2 handfuls': '6 handfuls',
    '1 small handful': '3 small handfuls',
    '1 large handful each': '3 large handfuls each',
    '1 small handful each': '3 small handfuls each',
    '1 pinch': '3 pinches',
    '1 splash': '3 splashes',
    '1 knob': '3 knobs'
  };
  Object.keys(cases).forEach((amount) => {
    const r = scaleAmount(amount, 3, WORDS);
    assert.strictEqual(r.text, cases[amount]);
    assert.strictEqual(r.scaled, true, amount);
  });
});

test('a plural comes back to the singular at one', () => {
  assert.strictEqual(at('2 pinches', 0.5, WORDS), '1 pinch');
  assert.strictEqual(at('3 dashes', 1 / 3, WORDS), '1 dash');
  assert.strictEqual(at('2 splashes', 0.5, WORDS), '1 splash');
});

test('a range and a tilde survive the whole step', () => {
  assert.strictEqual(at('1–2 handfuls', 3, WORDS), '3–6 handfuls');
  assert.strictEqual(at('~1 handful', 3, WORDS), 'about 3 handfuls');
  assert.strictEqual(at('1–2 handfuls', 0.5, WORDS), '½–1 handful');
  // Both ends landing on the same step is one number, not "¼–¼".
  assert.strictEqual(at('1–2 handfuls', 0.1, WORDS), '¼ handful');
  assert.strictEqual(at('1–2 pinches', 0.1, WORDS), '½ pinch');
});

test('an amount that is only the measure counts as one of it', () => {
  // Real draft amounts: `amount: "pinch"`, `"dash"`, `"a handful"`,
  // `"small handful"`. No digit, but a singular measure is one.
  assert.strictEqual(at('pinch', 3, WORDS), '3 pinches');
  assert.strictEqual(at('dash', 2, WORDS), '2 dashes');
  assert.strictEqual(at('a handful', 3, WORDS), '3 handfuls');
  assert.strictEqual(at('small handful', 3, WORDS), '3 small handfuls');
  // At a factor that rounds back to one, the recipe's own words stand.
  assert.strictEqual(at('a handful', 1.1, WORDS), 'a handful');
  assert.strictEqual(scaleAmount('a handful', 1.1, WORDS).scaled, true);
  assert.strictEqual(at('pinch', 7 / 6, WORDS), 'pinch');
  // A handful with no number steps in quarters like one with a number.
  assert.strictEqual(at('a handful', 7 / 6, WORDS), '1¼ handfuls');
  // "a few" is not a number. Unscaled, and named on the line.
  assert.strictEqual(scaleAmount('a few handfuls', 3, WORDS).scaled, false);
  assert.strictEqual(scaleAmount('a few sprigs each', 3, WORDS).scaled, false);
  assert.strictEqual(scaleAmount('some', 3, WORDS).scaled, false);
});

test('the measure is a whole word, so nothing else is caught by it', () => {
  // `dash` must not step a dashi sachet, nor `pinch` a pinchos stick: a third
  // of three would read "1" either way, but two thirds of one would read "½".
  assert.strictEqual(at('1 pinchos', 2 / 3, WORDS), '⅔ pincho');
  assert.strictEqual(at('1 dashi sachet', 2 / 3, WORDS), '⅔ dashi sachet');
  assert.strictEqual(at('200 g', 2, WORDS), '400 g');
});

// --- the measure written into the item, with no amount at all -----------------

test('"a handful of fresh parsley" x3 is "3 handfuls of fresh parsley"', () => {
  const { scaleLeadingMeasure } = foodScale;
  const r = scaleLeadingMeasure('a handful of fresh parsley', 3, WORDS);
  assert.strictEqual(r.text, '3 handfuls of fresh parsley');
  assert.strictEqual(r.scaled, true);
});

test('a leading measure: a, an, one or nothing is ONE, and a size word is kept', () => {
  const lead = (text, f) => foodScale.scaleLeadingMeasure(text, f, WORDS).text;
  // Real `item:` lines.
  assert.strictEqual(lead('pinch of salt', 3), '3 pinches of salt');
  assert.strictEqual(lead('a good pinch of salt', 2), '2 good pinches of salt');
  assert.strictEqual(lead('A large handful of fresh coriander, to serve', 3),
    '3 large handfuls of fresh coriander, to serve');
  assert.strictEqual(lead('small handful of parsley, roughly chopped', 2),
    '2 small handfuls of parsley, roughly chopped');
  assert.strictEqual(lead('knob of butter, for the tin', 2), '2 knobs of butter, for the tin');
  assert.strictEqual(lead('a splash of lime juice', 4), '4 splashes of lime juice');
  assert.strictEqual(lead('one handful of rocket', 2), '2 handfuls of rocket');
  // A digit counts as itself.
  assert.strictEqual(lead('2 handfuls of rocket', 2), '4 handfuls of rocket');
  // The page's text node starts with the template's own whitespace; kept.
  assert.strictEqual(lead('\n            a handful of mint, chopped\n', 3),
    '\n            3 handfuls of mint, chopped\n');
});

test('at one, a leading measure keeps the recipe\'s own words', () => {
  const r = foodScale.scaleLeadingMeasure('a handful of fresh parsley', 1.1, WORDS);
  assert.strictEqual(r.text, 'a handful of fresh parsley');
  assert.strictEqual(r.scaled, true, 'it scaled, to the one it started with');
  assert.strictEqual(
    foodScale.scaleLeadingMeasure('a pinch of salt', 7 / 6, WORDS).text, 'a pinch of salt');
  // A handful in the item steps in quarters, as one in the amount does.
  assert.strictEqual(
    foodScale.scaleLeadingMeasure('a handful of fresh parsley', 7 / 6, WORDS).text,
    '1¼ handfuls of fresh parsley');
  assert.strictEqual(
    foodScale.scaleLeadingMeasure('a sprig of thyme', 7 / 6, WORDS).text,
    '1¼ sprigs of thyme');
  // Anything but one is a number, in the same glyphs the amounts use.
  assert.strictEqual(
    foodScale.scaleLeadingMeasure('a handful of fresh parsley', 2 / 3, WORDS).text,
    '¾ handful of fresh parsley');
  assert.strictEqual(
    foodScale.scaleLeadingMeasure('a handful of fresh parsley', 1.5, WORDS).text,
    '1½ handfuls of fresh parsley');
});

test('"a few" is not a number: Tabasco stays as written and is named', () => {
  // It must come back unscaled, so the page lists it.
  const { scaleLeadingMeasure, noteName } = foodScale;
  const tabasco = 'a few dashes of Tabasco sauce to taste';
  const r = scaleLeadingMeasure(tabasco, 3, WORDS);
  assert.strictEqual(r.text, tabasco);
  assert.strictEqual(r.scaled, false);
  assert.strictEqual(noteName(tabasco, WORDS), 'Tabasco sauce');

  ['a few handfuls of wild rocket leaves', 'some handfuls of rocket',
    'a couple of handfuls of rocket', 'several pinches of salt',
    'handfuls of rocket', 'a handfuls of rocket'].forEach((text) => {
    assert.strictEqual(scaleLeadingMeasure(text, 3, WORDS).scaled, false, text);
  });
});

test('an item that does not open with a whole measure is not touched', () => {
  const { scaleLeadingMeasure } = foodScale;
  ['salt, to taste', 'cream of tartar', 'a slab of salted butter, to finish',
    'a glass of robust red wine', 'fresh parsley, a handful of it',
    'handful fresh parsley', ''].forEach((text) => {
    const r = scaleLeadingMeasure(text, 3, WORDS);
    assert.strictEqual(r.text, text);
    assert.strictEqual(r.scaled, false, text);
  });
  // No list, no scaling: the caller that hands nothing over changes nothing.
  assert.strictEqual(scaleLeadingMeasure('a handful of parsley', 3).scaled, false);
  // A pat is a stepped measure, so one written into the item scales like a
  // handful written there.
  assert.strictEqual(
    scaleLeadingMeasure('a pat of salted butter, to finish', 3, WORDS).text,
    '3 pats of salted butter, to finish');
});

test('"2 large" still scales with the list in hand', () => {
  // scaling.yml says why a size word must never join a step list; this is what
  // would notice (#1005).
  assert.strictEqual(scaleAmount('2 large', 2, WORDS).text, '4 large');
  assert.strictEqual(scaleAmount('4 medium', 0.5, WORDS).text, '2 medium');
  assert.strictEqual(scaleAmount('1 small', 3, WORDS).text, '3 small');
});

test('counts of things you can pick up scale -- Helen: "4 sprigs double is 8, and so on"', () => {
  // Whole multiples. The step lists change only the fractions, which the two
  // tests below pin.
  assert.strictEqual(scaleAmount('4 sprigs', 2, WORDS).text, '8 sprigs');
  assert.strictEqual(scaleAmount('1 bunch', 2, WORDS).text, '2 bunches');
  assert.strictEqual(scaleAmount('3–4 drops', 2, WORDS).text, '6–8 drops');
  assert.strictEqual(scaleAmount('5 twists', 2, WORDS).text, '10 twists');
  assert.strictEqual(scaleAmount('2 lots', 2, WORDS).text, '4 lots');
});

test('a handful, a sprig and a bunch go to the nearest quarter, in fractions -- never 1.17', () => {
  // Seven for six must not read "1.17 sprigs": the nearest quarter, written as
  // a fraction.
  assert.deepStrictEqual(WORDS.quarterStep, ['handful', 'sprig', 'bunch']);
  assert.strictEqual(scaleAmount('1 sprig', 7 / 6, WORDS).text, '1¼ sprigs');
  assert.strictEqual(scaleAmount('1 bunch', 7 / 6, WORDS).text, '1¼ bunches');
  assert.strictEqual(scaleAmount('1 sprig', 2 / 3, WORDS).text, '¾ sprig');
  assert.strictEqual(scaleAmount('1 sprig', 4 / 3, WORDS).text, '1¼ sprigs');
  assert.strictEqual(scaleAmount('3 sprigs', 0.5, WORDS).text, '1½ sprigs');
  assert.strictEqual(scaleAmount('2 sprigs', 0.5, WORDS).text, '1 sprig');
  assert.strictEqual(scaleAmount('1 sprig', 0.1, WORDS).text, '¼ sprig',
    'never less than a quarter');
  assert.strictEqual(scaleAmount('2 large sprigs', 7 / 6, WORDS).text, '2¼ large sprigs');
  assert.strictEqual(scaleAmount('2–3 sprigs', 7 / 6, WORDS).text, '2¼–3½ sprigs');
  // Nothing printed for either measure is ever a decimal.
  [7 / 6, 5 / 6, 2 / 3, 1.1, 0.37, 3.3].forEach((factor) => {
    ['1 sprig', '3 sprigs', '1 bunch', '2 small bunches'].forEach((amount) => {
      assert.ok(!/\d\.\d/.test(scaleAmount(amount, factor, WORDS).text),
        amount + ' x' + factor + ' -> ' + scaleAmount(amount, factor, WORDS).text);
    });
  });
  // A twist is a half-step count, not a quarter one (the test below).
  assert.strictEqual(scaleAmount('5 twists', 2 / 3, WORDS).text, '3½ twists');
  // And handed no list, a sprig scales as it did before.
  assert.strictEqual(scaleAmount('1 sprig', 4 / 3, {}).text, '1⅓ sprigs');
});

test('drops, twists, lots and pats step in halves -- Helen: "round to the nearest 1/2"', () => {
  // Smaller than handfuls and sprigs, so the nearest half rather than the
  // nearest quarter.
  assert.deepStrictEqual(yamlList('scaling.yml', 'half_step_counts'),
    ['drop', 'twist', 'lot', 'pat']);
  assert.strictEqual(scaleAmount('5 twists', 2 / 3, WORDS).text, '3½ twists');
  assert.strictEqual(scaleAmount('2 pats', 2 / 3, WORDS).text, '1½ pats');
  assert.strictEqual(scaleAmount('3–4 drops', 7 / 6, WORDS).text, '3½–4½ drops');
  assert.strictEqual(scaleAmount('1 lot', 7 / 6, WORDS).text, '1 lot');
  assert.strictEqual(scaleAmount('1 drop', 0.1, WORDS).text, '½ drop');
  // Whole multiples are what they always were.
  assert.strictEqual(scaleAmount('1 pat', 2, WORDS).text, '2 pats');
  assert.strictEqual(scaleAmount('2 pats', 0.5, WORDS).text, '1 pat');
  assert.strictEqual(scaleAmount('2 large pats', 2, WORDS).text, '4 large pats');
  assert.strictEqual(scaleAmount('2 large pats', 0.5, WORDS).text, '1 large pat');
  assert.strictEqual(scaleAmount('2 pats', 2, WORDS).scaled, true);
});

test('a weight in the amount\'s bracket scales with it, whatever the amount is', () => {
  // A weight lives in the amount, never the item, so it moves (DECISIONS §5).
  assert.strictEqual(at('1 bunch (25 g)', 0.5, WORDS), '½ bunch (13 g)');
  assert.strictEqual(at('1 bunch (about 25 g)', 0.5, WORDS), '½ bunch (about 13 g)');
  assert.strictEqual(at('1 bunch (about 25 g)', 2, WORDS), '2 bunches (about 25 g each)');
  assert.strictEqual(at('1 (about 600 g)', 0.5, WORDS), '½ (about 300 g)');
  assert.strictEqual(at('2 medium (about 225 g)', 0.5, WORDS), '1 medium (about 113 g)');
  assert.strictEqual(at('8 oz (225 g)', 0.5, WORDS), '4 oz (113 g)');
  assert.strictEqual(at('1 bottle (750 ml)', 0.5, WORDS), '½ bottle (375 ml)');
  // A bare count with a bracket still tells the item its noun is now one.
  assert.strictEqual(scaleAmount('2 (about 300 g)', 0.5, WORDS).one, true);
  assert.strictEqual(scaleAmount('1 (about 600 g)', 2, WORDS).many, true);
});

test('a size "each" never scales, and is said only of more than one (DECISIONS §5)', () => {
  assert.strictEqual(at('1 (about 2 kg each)', 1, WORDS), '1 (about 2 kg)');
  assert.strictEqual(at('1 (about 2 kg each)', 2, WORDS), '2 (about 2 kg each)');
  assert.strictEqual(at('1 (about 5–5.5 kg each)', 3, WORDS), '3 (about 5–5.5 kg each)');
  assert.strictEqual(at('2 (about 150 g each)', 2, WORDS), '4 (about 150 g each)');
  assert.strictEqual(at('2 (about 150 g each)', 0.5, WORDS), '1 (about 150 g)');
});

test('one counted thing\'s bracket is its size, so more of them are that size each (DECISIONS §5)', () => {
  assert.strictEqual(at('1 (about 2 kg)', 1, WORDS), '1 (about 2 kg)');
  assert.strictEqual(at('1 (about 2 kg)', 2, WORDS), '2 (about 2 kg each)');
  assert.strictEqual(at('1 (about 5–5.5 kg)', 3, WORDS), '3 (about 5–5.5 kg each)');
  assert.strictEqual(at('1 large (about 400 g)', 2, WORDS), '2 large (about 400 g each)');
  // A share of the one thing is a share of its size.
  assert.strictEqual(at('1 large (about 400 g)', 0.5, WORDS), '½ large (about 200 g)');
});

test('several counted things\' bracket is their total, and says so once scaled (DECISIONS §5)', () => {
  assert.strictEqual(at('2 (about 300 g)', 1, WORDS), '2 (about 300 g)');
  assert.strictEqual(at('2 (about 300 g)', 2, WORDS), '4 (about 600 g total)');
  // Down to one, the bracket is that one's size again.
  assert.strictEqual(at('2 (about 300 g)', 0.5, WORDS), '1 (about 150 g)');
  // A spoon and its grams are one amount said twice, never a total.
  assert.strictEqual(at('1 tsp (6 g)', 2, WORDS), '2 tsp (12 g)');
  assert.strictEqual(at('2 tbsp (30 ml)', 2, WORDS), '4 tbsp (60 ml)');
  assert.strictEqual(at('1 cup (180 g)', 2, WORDS), '2 cups (360 g)');
  assert.strictEqual(at('8 oz (225 g)', 2, WORDS), '16 oz (450 g)');
});

test('the index shopping list buys whole ones, and quotes this page\'s own figure beside them', () => {
  // The same measures, two jobs. This page says what to USE; the shortlist's
  // shopping list says what to BUY, the next whole one, with the amount asked
  // for in brackets, stepped as this page steps it.
  const FSL = require('../../assets/js/food-shopping-list.js');
  const row = (amount, scale) => {
    const item = FSL.build(
      [{ amount: amount, name: 'fresh flat-leaf parsley', aisle: 'produce', scale: scale }],
      { aisles: [{ key: 'produce', label: 'Produce' }],
        wholeMeasures: WORDS.halfStep, quarterMeasures: WORDS.quarterStep })[0].items[0];
    return item.text + (item.aside ? ' (' + item.aside + ')' : '');
  };
  assert.strictEqual(row('1 handful', 2), '2 handfuls');
  assert.strictEqual(row('2 handfuls', 0.5), '1 handful');
  assert.strictEqual(row('1 small handful', 2), '2 small handfuls');
  // Seven portions of a recipe for six: 1¼ here, and the list buys two and
  // quotes this page's figure.
  assert.strictEqual(scaleAmount('1 handful', 7 / 6, WORDS).text, '1¼ handfuls');
  assert.strictEqual(row('1 handful', 7 / 6), '2 handfuls (1¼ in the recipes)');
  assert.strictEqual(row('1 handful', 1.5), '2 handfuls (1½ in the recipes)');
  // A pinch is in halves on both, so the two agree.
  assert.strictEqual(scaleAmount('1 pinch', 7 / 6, WORDS).text, '1 pinch');
  assert.strictEqual(row('1 pinch', 7 / 6), '1 pinch');
  assert.strictEqual(scaleAmount('1 pinch', 1.5, WORDS).text, '1½ pinches');
  assert.strictEqual(row('1 pinch', 1.5), '2 pinches (1½ in the recipes)');
  // A sprig is in quarters on both.
  assert.strictEqual(scaleAmount('1 sprig', 7 / 6, WORDS).text, '1¼ sprigs');
  assert.strictEqual(row('1 sprig', 7 / 6), '2 sprigs (1¼ in the recipes)');
});

test('with no list given, a handful scales as it did before #1125', () => {
  // The list is passed in, never assumed: a caller that hands none over gets
  // the old linear arithmetic rather than a guess at what the data says.
  assert.strictEqual(at('1 handful', 7 / 6), '1.17 handfuls');
  assert.strictEqual(at('1 handful', 7 / 6, {}), '1.17 handfuls');
  assert.strictEqual(at('1 handful', 7 / 6, { halfStep: [] }), '1.17 handfuls');
});

test('the note names the ingredient -- Helen\'s Tabasco example, verbatim', () => {
  const { noteName } = foodScale;
  // "few dashes of Tabasco sauce to taste, unless feeding Helen" ->
  // "Not scaled: Tabasco sauce"
  assert.strictEqual(
    noteName('few dashes of Tabasco sauce to taste, unless feeding Helen', WORDS),
    'Tabasco sauce');
});

test('the note name drops the preparation and the aside', () => {
  const { noteName } = foodScale;
  // Real `item:` lines, as the row prints them once the amount is taken out.
  assert.strictEqual(noteName('fresh flat-leaf parsley, chopped', WORDS),
    'fresh flat-leaf parsley');
  assert.strictEqual(noteName('paprika, unless feeding Helen', WORDS), 'paprika');
  assert.strictEqual(noteName('coriander, torn (optional)', WORDS), 'coriander');
  assert.strictEqual(noteName('milk (any kind), to glaze', WORDS), 'milk');
  assert.strictEqual(noteName('salt, to taste', WORDS), 'salt');
  assert.strictEqual(noteName('lemongrass paste to taste', WORDS), 'lemongrass paste');
  assert.strictEqual(noteName('  sultanas \n ', WORDS), 'sultanas');
});

test('the note name drops a measure written into the item', () => {
  const { noteName } = foodScale;
  assert.strictEqual(noteName('a few dashes of Tabasco sauce to taste', WORDS),
    'Tabasco sauce');
  assert.strictEqual(noteName('a few handfuls of wild rocket leaves', WORDS),
    'wild rocket leaves');
  assert.strictEqual(noteName('A large handful of fresh coriander, to serve', WORDS),
    'fresh coriander');
  assert.strictEqual(noteName('a good pinch of salt', WORDS), 'salt');
  assert.strictEqual(noteName('pinch of salt', WORDS), 'salt');
  // `pat` is a declared measure, so its phrase goes too.
  assert.strictEqual(noteName('a few pats of salted butter, to finish', WORDS),
    'salted butter');
  // A word that is on neither list is left alone.
  assert.strictEqual(noteName('a slab of salted butter, to finish', WORDS),
    'a slab of salted butter');
});

test('"of" inside a name is not a measure phrase', () => {
  // ingredient_words.yml's own trap: stripping up to any "of" would hand back
  // "tartar" and "soda". Only a DECLARED measure before the "of" is cut.
  const { noteName } = foodScale;
  assert.strictEqual(noteName('cream of tartar', WORDS), 'cream of tartar');
  assert.strictEqual(noteName('bicarbonate of soda', WORDS), 'bicarbonate of soda');
  assert.strictEqual(noteName('a glass of robust red wine, preferably Cab or Merlot', WORDS),
    'a glass of robust red wine');
});

test('a note name is never cut to nothing', () => {
  const { noteName } = foodScale;
  assert.strictEqual(noteName('to taste', WORDS), 'to taste');
  assert.strictEqual(noteName('(optional) capers', WORDS), '(optional) capers');
  assert.strictEqual(noteName('', WORDS), '');
  assert.strictEqual(noteName('sea salt, to taste'), 'sea salt');
});

test('a scaled amount says it moved', () => {
  assert.strictEqual(scaleAmount('200 g', 2).scaled, true);
});

test('a factor that is not a positive number leaves the amount alone', () => {
  assert.strictEqual(scaleAmount('200 g', 0).text, '200 g');
  assert.strictEqual(scaleAmount('200 g', NaN).scaled, false);
});

// --- #1286: on a `makes:` recipe the box counts the thing made -----------------
// The specs below are what _plugins/food_yield.rb returns for the real line
// named beside each (tests/test_food_yield.py pins that half). This file is the
// other half: what a press of plus does, and what the box and the word after it
// say.
const { yieldMode, portionsMode } = foodScale;

/** Press plus or minus `presses` times from `from`, as recipe-scale.js does. */
function press(mode, from, delta, presses) {
  let n = from;
  for (let i = 0; i < (presses || 1); i += 1) n = mode.clamp(mode.step(n, delta));
  return n;
}

/** The control as it reads: the box, then the word. */
function reads(mode, n) {
  return mode.box(n) + ' ' + mode.word(n);
}

// "4–6 waffles, depending on your waffle iron": a range reads as its lower
// number.
const WAFFLES = { kind: 'count', base: 4, stem: 'waffles', rest: '',
  invariable: false, singular: false, times: false, plus: false };

test('#1286: the waffles step in WHOLE RECIPES -- 4 waffles, 8 waffles, 12', () => {
  // The buttons multiply the recipe in integers and the box shows the count
  // that makes; a step of one waffle would need eggs in fractions.
  const mode = yieldMode(WAFFLES);
  assert.strictEqual(mode.base, 4);
  assert.strictEqual(reads(mode, mode.base), '4 waffles');
  assert.strictEqual(reads(mode, press(mode, 4, 1)), '8 waffles');
  assert.strictEqual(reads(mode, press(mode, 4, 1, 2)), '12 waffles');
  // The ingredients scale by a whole number, always.
  assert.strictEqual(press(mode, 4, 1) / mode.base, 2);
  assert.strictEqual(press(mode, 4, 1, 2) / mode.base, 3);
  assert.strictEqual(reads(mode, press(mode, 8, -1)), '4 waffles');
});

test('#1286: a typed figure goes to the nearest whole recipe, and never to a part of one', () => {
  // The box shows a derived figure, so what is typed is a request, not a value:
  // 7 waffles is nearer two recipes than one, and never x1½.
  const mode = yieldMode(WAFFLES);
  assert.strictEqual(mode.clamp(7), 8);
  assert.strictEqual(mode.clamp(5), 4);
  assert.strictEqual(mode.clamp(9), 8);
  assert.strictEqual(mode.clamp(11), 12);
  [5, 6, 7, 9, 10, 11, 13, 14, 23].forEach((typed) => {
    const multiple = mode.clamp(typed) / mode.base;
    assert.strictEqual(multiple, Math.round(multiple), `typing ${typed} gave x${multiple}`);
  });
});

test('#1286: a figure on a half is a range of one -- "5–6", then "11", then "16–17"', () => {
  // A figure that lands on a half prints as a range of one. Nothing published
  // starts on one; a halved odd count is what reaches it.
  const mode = yieldMode({ kind: 'count', base: 5.5, stem: 'buns', rest: '',
    invariable: false, singular: false, times: false, plus: false });
  assert.strictEqual(reads(mode, mode.base), '5–6 buns');
  assert.strictEqual(reads(mode, press(mode, 5.5, 1)), '11 buns');
  assert.strictEqual(reads(mode, press(mode, 5.5, 1, 2)), '16–17 buns');
  assert.strictEqual(press(mode, 5.5, 1) / mode.base, 2);
  assert.strictEqual(foodScale.yieldBox(5.5), '5–6');
  assert.strictEqual(foodScale.yieldBox(5), '5');
});

test('#1286: "64+" keeps its plus -- 64+ tiny macarons, 128+ tiny macarons', () => {
  const mode = yieldMode({ kind: 'count', base: 64, stem: 'tiny macarons', rest: '',
    invariable: false, singular: false, times: false, plus: true });
  assert.strictEqual(reads(mode, mode.base), '64+ tiny macarons');
  assert.strictEqual(reads(mode, press(mode, 64, 1)), '128+ tiny macarons');
  assert.strictEqual(reads(mode, press(mode, 64, 1, 2)), '192+ tiny macarons');
});

test('#1286: "one 8-inch cake" is one; two read "2 × 8-inch cakes"', () => {
  // A digit straight before "8-inch" is unreadable and the box is a number, so
  // a × stands between them.
  const mode = yieldMode({ kind: 'count', base: 1, stem: '8-inch cake', rest: '',
    invariable: false, singular: true, times: true, plus: false });
  assert.strictEqual(reads(mode, mode.base), '1 × 8-inch cake');
  assert.strictEqual(reads(mode, press(mode, 1, 1)), '2 × 8-inch cakes');
  assert.strictEqual(reads(mode, press(mode, 2, -1)), '1 × 8-inch cake');
  assert.strictEqual(press(mode, 1, 1) / mode.base, 2);

  const pie = yieldMode({ kind: 'count', base: 1, stem: 'pie', rest: '',
    invariable: false, singular: true, times: false, plus: false });
  assert.strictEqual(reads(pie, 1), '1 pie');
  assert.strictEqual(reads(pie, 3), '3 pies');
});

test('#1561: whole birds and joints step 1, 2, 3 and take their own plurals', () => {
  const one = (stem, rest) => yieldMode({ kind: 'count', base: 1, stem: stem, rest: rest || '',
    invariable: false, singular: true, times: false, plus: false });
  [['turkey', '', '2 turkeys'], ['goose', '', '2 geese'],
    ['leg', ' of lamb', '2 legs of lamb']].forEach(([stem, rest, two]) => {
    const mode = one(stem, rest);
    assert.strictEqual(reads(mode, 1), '1 ' + stem + rest);
    assert.strictEqual(reads(mode, press(mode, 1, 1)), two, `two of "1 ${stem}${rest}"`);
    assert.strictEqual(press(mode, 1, 1, 2), 3, `${stem}: plus twice is three`);
    assert.strictEqual(press(mode, 1, -1), 1, `${stem}: minus at one stays at one, never a half`);
    assert.strictEqual(mode.clamp(1.4), 1, `${stem}: a typed 1.4 is one`);
  });
});

test('#1561: two birds are a size each, and the item says birds', () => {
  const NOUNS = ['turkey', 'goose', 'leg', 'crown', 'ham', 'saddle'];
  const two = foodScale.scaleAmount('1 (about 6 kg)', 2);
  assert.strictEqual(two.text, '2 (about 6 kg each)');
  assert.strictEqual(two.many, true, 'the item must be told to go plural');
  [['whole turkey, jointed', 'whole turkeys, jointed'], ['fresh goose', 'fresh geese'],
    ['bone-in leg of lamb', 'bone-in legs of lamb'],
    ['boned saddle of lamb, skirts removed', 'boned saddles of lamb, skirts removed'],
    ['raw bone-in gammon ham, smoked or unsmoked', 'raw bone-in gammon hams, smoked or unsmoked'],
    ['cockerel crown (legs removed)', 'cockerel crowns (legs removed)']].forEach(([item, many]) => {
    assert.strictEqual(foodScale.pluralItem(item, NOUNS), many);
  });
});

test('#1286: a dozen stays a dozen -- "1 dozen" doubled is "2 dozen"', () => {
  // "dozen" is invariable: it takes no plural at two.
  const mode = yieldMode({ kind: 'count', base: 1, stem: 'dozen mince pies', rest: '',
    invariable: true, singular: true, times: false, plus: false });
  assert.strictEqual(reads(mode, mode.base), '1 dozen mince pies');
  assert.strictEqual(reads(mode, press(mode, 1, 1)), '2 dozen mince pies');
  // Half of 3 dozen is 18 (#1636), not "1–2 dozen".
  const three = yieldMode({ kind: 'count', base: 3, stem: 'dozen', rest: '',
    invariable: true, singular: false, times: false, plus: false }, true);
  assert.strictEqual(reads(three, press(three, 3, -1)), '1½ dozen');
  assert.strictEqual(press(mode, 1, 1) / mode.base, 2);
});

test('#1286: a yield written with "of" carries the rest along', () => {
  // grandmas-scones: "2 large rounds of 4". Two recipes make four rounds.
  const mode = yieldMode({ kind: 'count', base: 2, stem: 'large rounds', rest: ' of 4',
    invariable: false, singular: false, times: false, plus: false });
  assert.strictEqual(reads(mode, 2), '2 large rounds of 4');
  assert.strictEqual(reads(mode, press(mode, 2, 1)), '4 large rounds of 4');
});

test('#1286: a volume scales by whole orders -- 950 ml, 1900 ml, 2850 ml', () => {
  const mode = yieldMode({ kind: 'measure', base: 950, unit: 'ml', prefix: '' });
  assert.strictEqual(reads(mode, mode.base), '950 ml');
  assert.strictEqual(reads(mode, press(mode, 950, 1)), '1900 ml');
  assert.strictEqual(reads(mode, press(mode, 950, 1, 2)), '2850 ml');
  assert.strictEqual(press(mode, 950, 1) / mode.base, 2);
  // A typed figure goes to the nearest whole order.
  assert.strictEqual(mode.clamp(2000), 1900);
  assert.strictEqual(mode.clamp(2500), 2850);
});

test('#1286: a litre takes its plural, a gram does not', () => {
  const litre = yieldMode({ kind: 'measure', base: 1, unit: 'litre', prefix: '' });
  assert.strictEqual(reads(litre, 1), '1 litre');
  assert.strictEqual(reads(litre, press(litre, 1, 1)), '2 litres');
  const grams = yieldMode({ kind: 'measure', base: 75, unit: 'g', prefix: 'approx.' });
  assert.strictEqual(reads(grams, press(grams, 75, 1)), '150 g');
});

test('#1286: a `serves:` recipe steps a portion at a time, as it always did', () => {
  const mode = portionsMode(6);
  assert.strictEqual(mode.base, 6);
  assert.strictEqual(mode.box(7), '7');
  assert.strictEqual(press(mode, 6, 1), 7);
  assert.strictEqual(press(mode, 6, -1, 9), 1);
  assert.strictEqual(mode.clamp(2.6), 3);
  // The word "portions" is the markup's; the mode never rewrites it.
  assert.strictEqual(mode.word(7), null);
});

// --- the one step below a whole recipe ----------------------------------------
// A half is offered below one whole recipe and never between two. The build
// decides which recipes get it (tests/test_food_yield.py); the second argument
// here is that verdict.

// An odd count is the one case that halves to a range of one, so these tests
// use a count of five rather than a real recipe's line.
const FIVE_WAFFLES = { ...WAFFLES, base: 5 };

test('#1286: with the half step, a count of five goes ½, 1, 2, 3 -- "2–3", 5, 10, 15', () => {
  // The verdict passed in is what a recipe that halves gets.
  const mode = yieldMode(FIVE_WAFFLES, true);
  const half = press(mode, 5, -1);
  assert.strictEqual(half / mode.base, 0.5);
  assert.strictEqual(reads(mode, half), '2–3 waffles');
  // Minus again stays at a half: there is nothing below it.
  assert.strictEqual(press(mode, half, -1), half);
  // Plus from a half is ONE recipe, not one and a half.
  assert.strictEqual(reads(mode, press(mode, half, 1)), '5 waffles');
  assert.strictEqual(reads(mode, press(mode, half, 1, 2)), '10 waffles');
});

test('#1286: there is no half recipe BETWEEN whole ones, stepped or typed', () => {
  const mode = yieldMode(FIVE_WAFFLES, true);
  const seen = new Set();
  let n = press(mode, 5, -1, 3);
  for (let i = 0; i < 6; i += 1) { seen.add(n / mode.base); n = press(mode, n, 1); }
  assert.deepStrictEqual([...seen], [0.5, 1, 2, 3, 4, 5]);
  // Typed: every whole number of waffles from 1 to 40 lands on ½ or a whole
  // multiple -- 7 or 8 waffles is never x1½.
  for (let typed = 1; typed <= 40; typed += 1) {
    const m = mode.clamp(typed) / mode.base;
    assert.ok(m === 0.5 || m === Math.round(m), `typing ${typed} gave x${m}`);
  }
  // Under three quarters of a recipe is a half; from there up it is one.
  assert.strictEqual(mode.clamp(3) / mode.base, 0.5);
  assert.strictEqual(mode.clamp(4) / mode.base, 1);
  assert.strictEqual(mode.clamp(0.1) / mode.base, 0.5);
});

test('#1286: WITHOUT the half step, one recipe is the floor and minus does nothing', () => {
  const mode = yieldMode(FIVE_WAFFLES, false);
  assert.strictEqual(press(mode, 5, -1), 5);
  assert.strictEqual(press(mode, 5, -1, 5), 5);
  assert.strictEqual(mode.clamp(1), 5);
  assert.strictEqual(mode.clamp(0.1), 5);
  // ...and the same for a caller that passes no verdict at all.
  assert.strictEqual(press(yieldMode(FIVE_WAFFLES), 5, -1), 5);
  const cream = yieldMode({ kind: 'measure', base: 950, unit: 'ml', prefix: '' });
  assert.strictEqual(reads(cream, press(cream, 950, -1)), '950 ml');
  assert.strictEqual(cream.clamp(100), 950);
});

test('#1286: what half a recipe makes, by shape', () => {
  const half = (mode) => reads(mode, press(mode, mode.base, -1));
  // 12 fairy cakes -> 6
  assert.strictEqual(half(yieldMode({ kind: 'count', base: 12, stem: 'fairy cakes', rest: '',
    invariable: false, singular: false, times: false, plus: false }, true)), '6 fairy cakes');
  // 64+ tiny macarons -> 32+
  assert.strictEqual(half(yieldMode({ kind: 'count', base: 64, stem: 'tiny macarons', rest: '',
    invariable: false, singular: false, times: false, plus: true }, true)), '32+ tiny macarons');
  // 2 burgers -> 1 burger: the one place a plural line reaches one.
  assert.strictEqual(half(yieldMode({ kind: 'count', base: 2, stem: 'burgers', rest: '',
    invariable: false, singular: false, times: false, plus: false }, true)), '1 burger');
  // 950 ml -> 475 ml; an odd measure is a range of one.
  assert.strictEqual(half(yieldMode({ kind: 'measure', base: 950, unit: 'ml' }, true)), '475 ml');
  assert.strictEqual(half(yieldMode({ kind: 'measure', base: 125, unit: 'ml' }, true)), '62–63 ml');
  // "1 batch" halves to "½ batch" where the build offers it (scaling.yml
  // `halvable_yields`), and stays at one where it does not.
  const batch = { kind: 'count', base: 1, stem: 'batch', rest: '',
    invariable: false, singular: true, times: false, plus: false };
  assert.strictEqual(half(yieldMode(batch, true)), '½ batch');
  assert.strictEqual(press(yieldMode(batch, false), 1, -1), 1);
  assert.strictEqual(yieldMode(batch, true).word(2), 'batches');
  // "1 batch, about 100 g": the grams move with the batches.
  const paste = Object.assign({}, batch, { also: { prefix: 'about', base: 100, unit: 'g' } });
  assert.strictEqual(reads(yieldMode(paste, true), 1), '1 batch, about 100 g');
  assert.strictEqual(reads(yieldMode(paste, true), 2), '2 batches, about 200 g');
  assert.strictEqual(half(yieldMode(paste, true)), '½ batch, about 50 g');
});

// --- "1 large egg", not "1 large eggs" -----------------------------------------
// A plural comes down to a single only where an amount scales to exactly one,
// as two eggs do at half a recipe.

/** ingredient_words.yml's `singulars`, read as the flat map it is. */
function yamlMap(file, key) {
  const lines = fs.readFileSync(
    path.join(__dirname, '..', '..', '_data', 'food', file), 'utf8').split('\n');
  const start = lines.indexOf(key + ':');
  assert.notStrictEqual(start, -1, `${file} has no top-level ${key}: key`);
  const out = {};
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line) && !line.startsWith('#')) break;
    const pair = /^\s+([^#:\s][^:]*):\s+(.+?)\s*$/.exec(line);
    if (pair) out[pair[1]] = pair[2];
  }
  return out;
}

const SINGULARS = yamlMap('ingredient_words.yml', 'singulars');

test('#1286: the singulars map was actually read', () => {
  assert.strictEqual(SINGULARS.potatoes, 'potato');
  assert.strictEqual(SINGULARS.leaves, 'leaf');
});

test('#1286: an amount that comes down to exactly one says so, and only then', () => {
  // grandmas-fairy-cakes: `amount: "2 large"`, `item: "eggs"`, at half a recipe.
  const r = scaleAmount('2 large', 0.5, WORDS);
  assert.strictEqual(r.text, '1 large');
  assert.strictEqual(r.one, true);
  assert.strictEqual(scaleAmount('2', 0.5, WORDS).one, true);
  assert.strictEqual(scaleAmount('4 medium', 0.25, WORDS).one, true);
  // Not one; or one already; or a unit that carries its own noun.
  assert.strictEqual(scaleAmount('4 large', 0.5, WORDS).one, false);
  assert.strictEqual(scaleAmount('2 large', 2, WORDS).one, false);
  assert.strictEqual(scaleAmount('1 large', 1, WORDS).one, false);
  assert.strictEqual(scaleAmount('2 cloves', 0.5, WORDS).one, false);
  assert.strictEqual(scaleAmount('2 cloves', 0.5, WORDS).text, '1 clove');
  assert.strictEqual(scaleAmount('2 tbsp', 0.5, WORDS).one, false);
  assert.strictEqual(scaleAmount('2 g', 0.5, WORDS).one, false);
  assert.strictEqual(scaleAmount('1–2', 0.5, WORDS).one, false);
});

test('#1286: "1 large egg, separated" -- the item\'s leading noun goes singular', () => {
  const one = (item) => foodScale.singularItem(item, SINGULARS);
  // The shapes the published collection writes.
  assert.strictEqual(one('eggs, separated'), 'egg, separated');
  assert.strictEqual(one('eggs'), 'egg');
  assert.strictEqual(one('egg yolks'), 'egg yolk');
  assert.strictEqual(one('free-range eggs, separated'), 'free-range egg, separated');
  assert.strictEqual(one('onions, peeled and halved'), 'onion, peeled and halved');
  assert.strictEqual(one('soft-boiled eggs, halved (optional)'), 'soft-boiled egg, halved (optional)');
  // The house's own irregulars, from the data.
  assert.strictEqual(one('bay leaves'), 'bay leaf');
  assert.strictEqual(one('tomatoes, quartered'), 'tomato, quartered');
  assert.strictEqual(one('sweet potatoes'), 'sweet potato');
  assert.strictEqual(one('dried juniper berries'), 'dried juniper berry');
  // The noun is before "of" / "in" / "like".
  assert.strictEqual(one('rashers of streaky bacon'), 'rasher of streaky bacon');
  assert.strictEqual(one('spring onions in thin strips'), 'spring onion in thin strips');
  // The page's text node carries the template's whitespace; kept exactly.
  assert.strictEqual(one('\n            eggs, separated\n          '),
    '\n            egg, separated\n          ');
});

test('#1286: an item that cannot be made singular safely is left as written', () => {
  const same = (item) => assert.strictEqual(foodScale.singularItem(item, SINGULARS), item);
  same('star anise');                       // no plural to remove (3 published lines)
  same('shallots or 1 onion, peeled');      // two things
  same('chives and/or parsley');
  same('chillies, sliced');                 // -ies, and not in the map
  same('mangoes');                          // -oes, and not in the map: never "mangoe"
  same('watercress');                       // -ss
  same('Jersey Royals');                    // a capital in the noun
  same('egg');
  same('');
  // With no map, the irregulars are left alone rather than guessed.
  assert.strictEqual(foodScale.singularItem('tomatoes'), 'tomatoes');
  assert.strictEqual(foodScale.singularItem('eggs'), 'egg');
});

test('"1 lemon" doubled is "2 lemons": a count written for one goes plural', () => {
  const NOUNS = ['lemon', 'lime', 'peach', 'apple'];
  const many = (item) => foodScale.pluralItem(item, NOUNS);
  assert.strictEqual(many('lemon'), 'lemons');
  assert.strictEqual(many('lemon, zested and juiced'), 'lemons, zested and juiced');
  assert.strictEqual(many('ripe peach, halved'), 'ripe peaches, halved');
  assert.strictEqual(many('\n   apple, cored\n  '), '\n   apples, cored\n  ');
  // Only a declared count noun; a mass noun or a two-thing head is left alone.
  assert.strictEqual(many('thyme'), 'thyme');
  assert.strictEqual(many('lemon or lime, juiced'), 'lemon or lime, juiced');
  assert.strictEqual(foodScale.pluralItem('lemon'), 'lemon');
  // scaleAmount says when: written for one or less, now more than one.
  assert.strictEqual(foodScale.scaleAmount('1', 2).many, true);
  assert.strictEqual(foodScale.scaleAmount('½', 4).many, true);
  assert.strictEqual(foodScale.scaleAmount('½', 2).many, false);
  assert.strictEqual(foodScale.scaleAmount('2', 2).many, false);
  assert.strictEqual(foodScale.scaleAmount('100 g', 2).many, false);
});

test('#1286: Delia\'s pancakes -- "about 8 pancakes" is 8 pancakes, then 16', () => {
  // The spec is what _plugins/food_yield.rb returns for `makes: "about 8
  // pancakes"` (tests/test_food_yield.py pins that); the "about" is printed by
  // the layout in front of the box, as it is for "about 300 ml".
  const mode = yieldMode({ kind: 'count', base: 8, prefix: 'about', stem: 'pancakes', rest: '',
    invariable: false, singular: false, times: false, plus: false }, false);
  assert.strictEqual(reads(mode, mode.base), '8 pancakes');
  assert.strictEqual(reads(mode, press(mode, 8, 1)), '16 pancakes');
  assert.strictEqual(reads(mode, press(mode, 8, 1, 2)), '24 pancakes');
});

test('metric: imperial measures print as the shopping list totals them', () => {
  const metric = { metric: true };
  assert.strictEqual(at('4 oz', 1, metric), '113 g');
  assert.strictEqual(at('½ lb', 1, metric), '227 g');
  assert.strictEqual(at('½ pint', 1, metric), '284 ml');
  assert.strictEqual(at('3 fl oz', 1, metric), '85 ml');
  assert.strictEqual(at('~8 oz', 1, metric), 'about 227 g');
  // Scaled first, then converted: 4 oz for twice as many.
  assert.strictEqual(at('4 oz', 2, metric), '227 g');
  // Off, the unit stays as written.
  assert.strictEqual(at('4 oz', 2), '8 oz');
  // Metric measures and spoons are untouched by it.
  assert.strictEqual(at('2 tbsp', 1, metric), '2 tbsp');
  assert.strictEqual(at('200 g', 1, metric), '200 g');
});

test('metric: which amounts are imperial, and which the switch rewrites', () => {
  const { isImperial, hasMetric } = foodScale;
  ['4 oz', '½ lb', '3 fl oz', '½ pint', '2 pints'].forEach((a) =>
    assert.strictEqual(isImperial(a), true, a));
  // A cup or an inch alone does not put the switch on a recipe...
  ['1 cup', '2 inches', '200 g', '2 tbsp', 'pinch', ''].forEach((a) =>
    assert.strictEqual(isImperial(a), false, a));
  // ...but is converted with the rest when it is on.
  assert.strictEqual(hasMetric('1 cup'), true);
  assert.strictEqual(hasMetric('2 tbsp'), false);
  assert.strictEqual(hasMetric('1 tbsp (1 oz)'), true);
});

test('#1286: a reading the box cannot use gives no mode at all', () => {
  // recipe-scale.js leaves the control hidden rather than show one that
  // cannot work.
  assert.strictEqual(yieldMode(null), null);
  assert.strictEqual(yieldMode({ kind: 'count', base: 0, stem: 'x' }), null);
  assert.strictEqual(yieldMode({}), null);
});

test('the recipe page scales "4 thick" to "8 thick", a size and not a unit', () => {
  assert.strictEqual(scaleAmount('4 thick', 2).text, '8 thick');
  assert.strictEqual(scaleAmount('3 thin', 2).text, '6 thin');
});

test('a worded amount with a bracket is one thing with its size (DECISIONS §5)', () => {
  const o = { halfStep: ['handful', 'pinch'] };
  assert.strictEqual(at('a large handful (about 15 g)', 1, o), 'a large handful (about 15 g)');
  assert.strictEqual(at('a large handful (about 15 g)', 2, o), '2 large handfuls (about 15 g each)');
  assert.strictEqual(at('a large handful (about 15 g)', 0.5, o), '½ large handful (about 7.5 g)');
  assert.strictEqual(at('a large handful', 2, o), '2 large handfuls');
});

test('half_steps: a litre yield steps by half a recipe throughout (DECISIONS §8.2)', () => {
  const mode = yieldMode({ kind: 'measure', base: 1.5, unit: 'l', prefix: 'about' }, true, true);
  const up = [];
  let n = 1.5;
  for (let i = 0; i < 3; i++) { n = mode.step(n, 1); up.push(mode.box(n)); }
  assert.deepStrictEqual(up, ['2.25', '3', '3.75']);
  assert.strictEqual(mode.box(mode.step(1.5, -1)), '0.75');
  assert.strictEqual(mode.box(mode.step(0.75, -1)), '0.75');
  assert.strictEqual(mode.box(mode.clamp(2)), '2.25');
  const plain = yieldMode({ kind: 'measure', base: 950, unit: 'ml' }, true);
  assert.strictEqual(plain.box(plain.step(950, 1)), '1900');
});

// --- #1617 group 1: a second amount in the line's words ------------------------

test('#1617: a measured amount after "or", "plus", "mixed with" or "beaten with" scales', () => {
  const said = (text, factor) => foodScale.scaleSecondAmounts(text, factor, WORDS);
  assert.strictEqual(said(' whole milk mixed with 90 ml water', 2),
    ' whole milk mixed with 180 ml water');
  assert.strictEqual(said(' cornflour mixed with 3 tbsp water', 2),
    ' cornflour mixed with 6 tbsp water');
  assert.strictEqual(said(' egg yolks, beaten with 1 tbsp water', 0.5),
    ' egg yolks, beaten with ½ tbsp water');
  assert.strictEqual(said(' vin jaune plus 2 tbsp held back', 2),
    ' vin jaune plus 4 tbsp held back');
  assert.strictEqual(said(' whole coriander seeds or 2 tsp ground coriander', 3),
    ' whole coriander seeds or 2 tbsp ground coriander');
  assert.strictEqual(said(' lemon or 30 ml lemon juice', 2), ' lemon or 60 ml lemon juice');
  // A line's note opens with the word, and a bracket restating the amount goes with it.
  assert.strictEqual(said('or 4 tsp ground coriander', 2), 'or 8 tsp ground coriander');
  assert.strictEqual(said('or 2 tsp (3.6 g) ground ginger', 2), 'or 4 tsp (7.2 g) ground ginger');
  // Both halves of an alternative move together.
  assert.strictEqual(said('or 50 ml red wine and 25 ml port for a richer version', 2),
    'or 100 ml red wine and 50 ml port for a richer version');
  // The other words that join a second amount to the first.
  assert.strictEqual(said(' bicarbonate of soda dissolved in 3 fl oz milk (any kind)', 2),
    ' bicarbonate of soda dissolved in 6 fl oz milk (any kind)');
  assert.strictEqual(said(' saffron threads, soaked in 1 tbsp boiling water', 2),
    ' saffron threads, soaked in 2 tbsp boiling water');
  assert.strictEqual(said(' egg whites, with 90 g caster sugar whisked in', 2),
    ' egg whites, with 180 g caster sugar whisked in');
  assert.strictEqual(said('or swap 25 g for fine semolina', 2), 'or swap 50 g for fine semolina');
  assert.strictEqual(said('or another 1 tbsp olive oil', 2), 'or another 2 tbsp olive oil');
  assert.strictEqual(said(' stock cube or 1 level tbsp stock powder', 2),
    ' stock cube or 2 level tbsp stock powder');
  // A rate is per one of the thing, however many there are.
  assert.strictEqual(said(' cinnamon stick or 1 tbsp ground cinnamon per stick', 2),
    ' cinnamon stick or 1 tbsp ground cinnamon per stick');
});

test('#1617: every other number in the words stands still, and so does the recipe at its own count', () => {
  const said = (text, factor) => foodScale.scaleSecondAmounts(text, factor, WORDS);
  for (const text of [
    ' lemons, both zested, 1 juiced',
    ' salmon, cut into four 2-inch fillets',
    ' stock powder or 1 stock cube',
    ' large onions or 3 large shallots',
    ' flour, plus extra for dusting',
    ' unsalted butter, softened for 30 minutes',
    ' stock powder, or 1 stock cube for each tbsp',
    ' tin with 2 handles, soaked in 3 changes of water'
  ]) assert.strictEqual(said(text, 2), text);
  assert.strictEqual(said(' whole milk mixed with 90 ml water', 1),
    ' whole milk mixed with 90 ml water');
});

test('#1634: a length is not a count, so its bracket is never "total"', () => {
  assert.strictEqual(scaleAmount('5 cm (15–25 g)', 2, WORDS).text, '10 cm (30–50 g)');
  assert.strictEqual(scaleAmount('2 large (about 400 g)', 2, WORDS).text, '4 large (about 800 g total)');
});

// --- #1617 group 3: no count of people that needs an amount nobody measures ---

const fits = (amount, factor) => foodScale.fitsAmount(amount, factor, WORDS);

test('#1617: a counted thing fits in quarters and no finer', () => {
  assert.strictEqual(fits('3 large', 0.5), true);        // 1½ eggs, DECISIONS §8.2
  assert.strictEqual(fits('1', 1.25), true);
  assert.strictEqual(fits('1 large', 7 / 6), false);     // 1.17 onions
  assert.strictEqual(fits('1 clove', 7 / 6), false);
  assert.strictEqual(fits('2 x 400 g tins', 1.25), true);
});

test('#1617: a spoon fits in eighths of a teaspoon, and under one eighth is a pinch', () => {
  assert.strictEqual(fits('1 tsp', 1.25), true);
  assert.strictEqual(fits('1 tsp', 7 / 6), false);
  assert.strictEqual(fits('1 tbsp', 4 / 3), true);       // 4 tsp
  assert.strictEqual(fits('1 heaped tsp', 7 / 6), false);
  assert.strictEqual(fits('¼ tsp', 0.25), true);         // a pinch
  assert.strictEqual(fits('1–2 tsp', 1.5), true);
  assert.strictEqual(fits('1–2 tsp', 7 / 6), false);
});

test('#1617: grams and millilitres round to the half gram, so they never refuse a count', () => {
  assert.strictEqual(fits('125 g', 2.5), true);
  assert.strictEqual(fits('100 g', 7 / 6), true);        // prints 116.5 g
  assert.strictEqual(fits('1 kg', 7 / 6), true);
  assert.strictEqual(fits('600 ml', 7 / 6), true);
  assert.strictEqual(fits('3 g', 1.25), true);           // prints 3.8 g
});

test('#1617: what steps for itself, has no count, or is a rate, a length or imperial always fits', () => {
  assert.strictEqual(fits('1 handful', 7 / 6), true);
  assert.strictEqual(fits('a pinch', 7 / 6), true);
  assert.strictEqual(fits('some', 7 / 6), true);
  assert.strictEqual(fits('250 g per person', 7 / 6), true);
  assert.strictEqual(fits('2.5-cm piece', 7 / 6), true);
  assert.strictEqual(fits('6 oz', 7 / 6), true);
  assert.strictEqual(fits('2 tbsp plus 1 tsp', 1.5), true);
  assert.strictEqual(fits('2 tbsp plus 1 tsp', 7 / 6), false);
});

test('#1617: minus and plus skip a count of people that does not fit, and a typed one goes to the nearest', () => {
  // Six people, one onion: threes fit (½, 1½), nothing between does.
  const onion = (factor) => fits('1 large', factor) && fits('300 g', factor);
  const mode = portionsMode(6, onion);
  assert.strictEqual(mode.step(6, 1), 9);
  assert.strictEqual(mode.step(9, 1), 12);
  assert.strictEqual(mode.step(6, -1), 3);
  assert.strictEqual(mode.step(3, -1), 3);               // nothing lower fits: it stays
  assert.strictEqual(mode.clamp(7), 6);
  assert.strictEqual(mode.clamp(8), 9);
  assert.strictEqual(mode.clamp(200), 99);
  // The recipe's own count fits whatever it holds, and no rule means every count.
  assert.strictEqual(portionsMode(5, () => false).clamp(5), 5);
  assert.strictEqual(portionsMode(6).step(6, 1), 7);
});
