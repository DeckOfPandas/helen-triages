// Tests for assets/js/cook-schedule.js: the arithmetic and temperature lines
// behind the methods page (food/reference/cooking-methods-and-timings/), no DOM.
//
//   node --test tests/js/cook-schedule.test.js
//
// Fixtures are hand-built in the data's shape, so no test depends on today's
// figures; tests/test_reference_data.py guards the data itself.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const CS = require('../../assets/js/cook-schedule.js');

// --- fixtures ---------------------------------------------------------------

const RATE = {
  id: 'standard', name: 'Standard', shape: 'rate', group: 'G',
  rate_min: 40, rate_max: 50, flat_add: 20
};
const RATE_WITH_MAX = {
  id: 'lowslow', name: 'Low and slow', shape: 'rate', group: 'G',
  rate_min: 55, rate_max: 75, flat_add: 10, flat_add_max: 15
};
const SEAR = {
  id: 'sear', name: 'High-heat sear, then reduce', shape: 'by_doneness', group: 'G',
  by_doneness: {
    rare: { rate_min: 33, rate_max: 33, flat_add: 20 },
    medium_rare: { rate_min: 38, rate_max: 38, flat_add: 20 },
    medium: { rate_min: 44, rate_max: 44, flat_add: 20 }
  }
};
const BLAST = {
  id: 'blast', name: 'Low, rest, then blast', shape: 'rate', group: 'G',
  rate_min: 60, rate_max: 60, then_min: 30, then_max: 40
};
const TOTAL = { id: 'well', name: 'Wellington', shape: 'total', group: 'W', total_min: 25, total_max: 35 };
const RELATIVE = { id: 'stuffed', name: 'Stuffed', shape: 'relative', group: 'G', relative_to: 'Same as plain; add ~20%' };
const ORPHAN = { id: 'orphan', name: 'Orphan', shape: 'relative', group: 'nowhere' };
const DISPUTED = { id: 'd', name: 'Disputed', shape: 'disputed', group: 'G' };
const ALL = [RATE, RATE_WITH_MAX, SEAR, BLAST, TOTAL, RELATIVE, ORPHAN, DISPUTED];

const TEMPS = {
  cookings: { hot_oven: {}, low_then_blast: { finishes: true }, wellington: {} },
  beef: { joint: {
    rests_to: { rare: [50, 52], medium_rare: [54, 57], well_done: [70, null] },
    out_at: {
      hot_oven: { rare: [42, 44], medium_rare: [46, 48], well_done: [62, 64] },
      low_then_blast: { rare: [45, 47], medium_rare: [49, 52], well_done: [65, 67] },
      wellington: { rare: [38, 40], medium_rare: [42, 44] }
    }
  } },
  ham: { gammon: { rests_to: [70, 75], out_at: { roasted: [67, 69] } } },
  poultry: {
    whole: { breast: { rests_to: [72, 74], out_at: { hot_oven: [68, 68] } }, leg: { at_least: 75, best: [79, 82] } },
    whole_duck_or_goose: { thigh: { at_least: 75, best: [79, 82] } },
    crown: { rests_to: [72, 74], out_at: { hot_oven: [68, 68] } },
    chicken_leg: { tender: [80, 90] }
  },
  slow_cooked: { tender: [90, 95] },
  pork: { joint: { rests_to: { medium: [63, 65], well_done: [73, 75] }, out_at: { hot_oven: { medium: [56, 58], well_done: [66, 68] } } } }
};

// --- formatting -------------------------------------------------------------

test('hhmm rounds to five minutes from 30 and stays compact', () => {
  assert.strictEqual(CS.hhmm(99.2), '1h40m');
  assert.strictEqual(CS.hhmm(120), '2h');
  assert.strictEqual(CS.hhmm(32), '30m');
});

test('under 30 minutes a time rounds to the minute, not to 5', () => {
  assert.strictEqual(CS.hhmm(12), '12m', 'lamb rack checks at 12 min');
  assert.strictEqual(CS.span(7, 10), '7m – 10m', 'a venison loin is 7–10 min, as the data says');
  assert.strictEqual(CS.hhmm(29.4), '29m');
});

test('span collapses when both ends round alike', () => {
  assert.strictEqual(CS.span(95, 97), '1h35m');
  assert.strictEqual(CS.span(60, 90), '1h – 1h30m');
});

test('degrees prints a pair, a point and an open end', () => {
  assert.strictEqual(CS.degrees([42, 44]), '42–44°C');
  assert.strictEqual(CS.degrees([68, 68]), '68°C');
  assert.strictEqual(CS.degrees([70, null]), '70°C+');
});

// --- resolving a method to minutes -------------------------------------------

test('rate: per kg plus the flat add, flat_add_max on the top end', () => {
  assert.deepStrictEqual(CS.resolve(RATE, 2, 'rare', ALL), { ok: true, mainLo: 100, lo: 100, hi: 120 });
  const r = CS.resolve(RATE_WITH_MAX, 2, 'rare', ALL);
  assert.strictEqual(r.lo, 120);
  assert.strictEqual(r.hi, 165);
});

test('a hot start counts: 2.4 kg of beef seared first is about 1h40m, not 1h20m', () => {
  const r = CS.resolve(SEAR, 2.4, 'rare', ALL);
  assert.strictEqual(CS.hhmm(r.lo), '1h40m');
});

test('by_doneness falls back to the nearest LOWER level it has', () => {
  // medium_well is not a level of SEAR: medium's rate, so a check comes early.
  assert.strictEqual(CS.resolve(SEAR, 1, 'medium_well', ALL).lo, 64);
  // blue is below every level: the first level.
  assert.strictEqual(CS.resolve(SEAR, 1, 'blue', ALL).lo, 53);
});

test('then_ minutes go in the total but not in mainLo', () => {
  const r = CS.resolve(BLAST, 2, 'rare', ALL);
  assert.deepStrictEqual([r.mainLo, r.lo, r.hi], [120, 150, 160]);
});

test('total is fixed whatever the weight', () => {
  assert.deepStrictEqual(CS.resolve(TOTAL, 9, 'rare', ALL), { ok: true, mainLo: 25, lo: 25, hi: 35 });
});

test('relative borrows the first rate row in its group, scaled', () => {
  const r = CS.resolve(RELATIVE, 2, 'rare', ALL);
  assert.strictEqual(r.lo, 120);
  assert.strictEqual(r.hi, 144);
});

test('a row with no figure, or no base, declines', () => {
  assert.strictEqual(CS.resolve(DISPUTED, 2, 'rare', ALL).ok, false);
  assert.strictEqual(CS.resolve(ORPHAN, 2, 'rare', ALL).ok, false);
});

// --- start checking at ----------------------------------------------------------

test('start checking at three quarters of the shortest main cook', () => {
  assert.strictEqual(CS.checkFrom(RATE, 2, 'rare', ALL), 75);
  // the then_ minutes are left out
  assert.strictEqual(CS.checkFrom(BLAST, 2, 'rare', ALL), 90);
});

test('check_from and check_from_per_kg override the three quarters', () => {
  assert.strictEqual(CS.checkFrom({ ...TOTAL, check_from: 15 }, 2, 'rare', ALL), 15);
  assert.strictEqual(CS.checkFrom({ ...RATE, check_from_per_kg: 30 }, 2, 'rare', ALL), 60);
});

test('a declining row has no check time', () => {
  assert.strictEqual(CS.checkFrom(DISPUTED, 2, 'rare', ALL), null);
});

test('orderMethods: shortest first, declining rows last', () => {
  const order = CS.orderMethods([DISPUTED, RATE_WITH_MAX, TOTAL, RATE], 2, 'rare').map(m => m.id);
  assert.deepStrictEqual(order, ['well', 'standard', 'lowslow', 'd']);
});

// --- temperatures ------------------------------------------------------------------

test('lookup splits a ref into node and way of cooking', () => {
  const hit = CS.lookup(TEMPS, 'beef.joint.hot_oven');
  assert.strictEqual(hit.node, TEMPS.beef.joint);
  assert.strictEqual(hit.cooking, 'hot_oven');
  assert.strictEqual(CS.lookup(TEMPS, 'poultry.whole.hot_oven').cooking, 'hot_oven');
  assert.strictEqual(CS.lookup(TEMPS, 'slow_cooked').cooking, null);
  assert.strictEqual(CS.lookup(TEMPS, 'beef.nope'), null);
});

// Each line read whole, as the row prints it.
const said = lines => lines.map(l => (l.who ? l.who + ' ' : '') + l.act + l.rest);

test('a method line says what to take it out at and what it rests to', () => {
  assert.deepStrictEqual(said(CS.tempLines(TEMPS, 'beef.joint.hot_oven', 'medium_rare')),
    ['out at 46–48°C → rest to 54–57°C']);
  assert.strictEqual(CS.tempLines(TEMPS, 'beef.joint.hot_oven', 'medium_rare')[0].act, 'out at 46–48°C');
  assert.deepStrictEqual(said(CS.tempLines(TEMPS, 'ham.gammon.roasted', 'rare')),
    ['out at 67–69°C → rest to 70–75°C']);
});

test('a way of cooking the data marks `finishes` finishes rather than rests', () => {
  assert.deepStrictEqual(said(CS.tempLines(TEMPS, 'beef.joint.low_then_blast', 'rare')),
    ['out at 45–47°C → finishes at 50–52°C']);
});

test('a level a way of cooking does not reach says so, and names the level', () => {
  assert.deepStrictEqual(CS.tempLines(TEMPS, 'beef.joint.wellington', 'well_done'),
    [{ who: '', act: '', rest: 'not advised for well done' }]);
});

test('birds, slow cooks and fork tests have their own lines', () => {
  assert.deepStrictEqual(said(CS.tempLines(TEMPS, 'poultry.whole.hot_oven', 'rare')),
    ['breast out at 68°C → rest to 72–74°C', 'leg out at 75°C or more, best 79–82°C']);
  assert.deepStrictEqual(said(CS.tempLines(TEMPS, 'poultry.whole_duck_or_goose', 'rare')),
    ['leg out at 75°C or more, best 79–82°C'], 'one leg line for all four birds, never "thigh"');
  assert.deepStrictEqual(said(CS.tempLines(TEMPS, 'slow_cooked', 'rare')), ['tender at 90–95°C']);
  assert.deepStrictEqual(said(CS.tempLines(TEMPS, null, 'rare')), ['until fork-tender']);
});

test('a jointed bird gives each part its own out-at line, named by its key', () => {
  const ref = { breast: 'poultry.crown.hot_oven', legs: 'poultry.chicken_leg' };
  assert.deepStrictEqual(said(CS.tempLines(TEMPS, ref, null)),
    ['breast out at 68°C → rest to 72–74°C', 'legs out at 80–90°C'],
    'every line of a jointed row opens "out at", the legs\' tender figure included');
  assert.deepStrictEqual(CS.levelsFor(TEMPS, [{ temp_ref: ref }]), []);
});

const TURKEY_JOINTED = { shape: 'parts', parts: [
  { part: 'crown', weight_share: 0.67, rate_min: 15, rate_max: 20, flat_add: 60, flat_add_max: 70 },
  { part: 'legs', when: 'in first', check_from: 90, lead_min: 30, lead_max: 45 }] };

test('a jointed turkey times its crown at two thirds of the bird\'s weight', () => {
  const [crown, legs] = CS.partTimes(TURKEY_JOINTED, 6, null, [TURKEY_JOINTED]);
  assert.deepStrictEqual([crown.lo, crown.hi, crown.check].map(Math.round), [120, 150, 90],
    'a 6 kg bird is a 4 kg crown: 15 × 4 + 60 to 20 × 4 + 70, checked at three quarters');
  assert.deepStrictEqual([legs.lo, legs.hi, legs.check].map(Math.round), [150, 195, 90],
    'the legs are the crown plus their 30–45 min head start, with a check of their own');
  assert.strictEqual(CS.resolve(TURKEY_JOINTED, 6, null, []).hi, legs.hi, 'the row lasts as long as its longest part');
});

test('a jointed row of fixed totals keeps its own times and words', () => {
  const goose = { shape: 'parts', parts: [
    { part: 'crown', when: 'in after 1h', check_from: 45, total_min: 60, total_max: 65 },
    { part: 'legs', when: 'in first', total_min: 150, total_max: 150, aside: 'finishing as the crown rests',
      confidence: 'low' }] };
  const [crown, legs] = CS.partTimes(goose, 5, null, [goose]);
  assert.deepStrictEqual([crown.check, crown.lo, crown.hi, crown.rough], [45, 60, 65, false]);
  assert.deepStrictEqual([legs.when, legs.lo, legs.aside, legs.rough],
    ['in first', 150, 'finishing as the crown rests', true]);
  assert.strictEqual(CS.checkFrom(goose, 5, null, [goose]), 45);
  assert.strictEqual(CS.partTimes({ shape: 'rate', rate_min: 20, rate_max: 20 }, 2, null, []), null);
});

test('a weight outside the band a timing was measured on names the band', () => {
  const row = { weight_min: 4.5, weight_max: 6.5, measured_on: '4.5–6.5 kg birds' };
  assert.strictEqual(CS.bandNote(row, 2.4), 'timing measured on 4.5–6.5 kg birds');
  assert.strictEqual(CS.bandNote(row, 7), 'timing measured on 4.5–6.5 kg birds');
  assert.strictEqual(CS.bandNote(row, 5), null, 'inside the band, no note');
  assert.strictEqual(CS.bandNote({ weight_min: 4, weight_max: 8 }, 2), null, 'no measured band, no note');
});

test('a relative row starts checking where its base does, not three quarters of the way', () => {
  const plain = { shape: 'rate', group: 'g', rate_min: 60, rate_max: 70, flat_add: 30, check_from_per_kg: 40 };
  const glazed = { shape: 'relative', group: 'g', relative_to: 'Same as plain equivalent' };
  const boneless = { shape: 'relative', group: 'g', relative_to: 'Add ~10% to time vs. same-weight bone-in' };
  const all = [plain, glazed, boneless];
  assert.strictEqual(CS.checkFrom(glazed, 2.4, 'medium', all), 96, '40 min/kg, as the plain row');
  assert.ok(Math.abs(CS.checkFrom(boneless, 2.4, 'medium', all) - 105.6) < 1e-9, 'and 10% more where its time is');
  const noCheck = { shape: 'rate', group: 'h', rate_min: 60, rate_max: 60, flat_add: 30 };
  const rel = { shape: 'relative', group: 'h', relative_to: 'Base method + final glazing stage' };
  assert.strictEqual(CS.checkFrom(rel, 2, null, [noCheck, rel]), 112.5, 'a base with no check: three quarters');
});

test('a total sourced only for well done says so when another level is chosen', () => {
  const leg = { shape: 'rate', group: 'g', rate_min: 60, rate_max: 70, total_for: 'well_done' };
  const glazed = { shape: 'relative', group: 'g', relative_to: 'Same as plain equivalent' };
  assert.strictEqual(CS.totalFor(leg, 'medium', [leg]), 'well_done');
  assert.strictEqual(CS.totalFor(leg, 'well_done', [leg]), null, 'well done chosen: the total is in all');
  assert.strictEqual(CS.totalFor(glazed, 'medium', [leg, glazed]), 'well_done', 'a relative row inherits it');
  const beef = { shape: 'by_doneness', by_doneness: { rare: {}, medium: {} } };
  assert.strictEqual(CS.totalFor(beef, 'well_done', [beef]), 'medium', 'well done borrows medium\'s rate');
  assert.strictEqual(CS.totalFor(beef, 'rare', [beef]), null);
});

test('a row\'s rest comes from its temperature node, by way of cooking or by bird', () => {
  const temps = {
    beef: { joint: { out_at: { hot_oven: {}, low_then_blast: {} }, rest: { hot_oven: [15, 20], low_then_blast: 0 } } },
    poultry: { whole: { breast: { out_at: { hot_oven: [68, 68] } }, rest: { chicken: 15, turkey: [30, 45] } },
               crown: { out_at: { hot_oven: [68, 68] }, rest: { chicken: 15, turkey: 20 } } },
    ham: { gammon: { out_at: { roasted: [67, 69] } } }
  };
  assert.deepStrictEqual(CS.restFor(temps, 'beef.joint.hot_oven', 'beef'), [15, 20]);
  assert.strictEqual(CS.restText([15, 20]), 'rest 15–20m');
  assert.strictEqual(CS.restText(CS.restFor(temps, 'beef.joint.low_then_blast', 'beef')), 'carve at once');
  assert.deepStrictEqual(CS.restFor(temps, 'poultry.whole.hot_oven', 'turkey'), [30, 45]);
  assert.strictEqual(CS.restText(CS.restFor(temps, 'poultry.crown.hot_oven', 'chicken')), 'rest 15m');
  assert.deepStrictEqual(CS.restFor(temps, { breast: 'poultry.crown.hot_oven', legs: 'x' }, 'turkey'), [20, 20],
    'a jointed row rests as its crown');
  assert.strictEqual(CS.restFor(temps, 'ham.gammon.roasted', 'ham'), null, 'nothing sourced, nothing shown');
});

const text = (html) => html.replace(/<[^>]+>/g, '').replace(/\u00a0/g, ' ');
const LINE_TEMPS = {
  beef: { joint: { out_at: { hot_oven: {} }, rest: { hot_oven: [15, 20] } } },
  pork: { joint: { out_at: { hot_oven: {} }, rest: { hot_oven: 15 } } }
};

test('the timing line ends with the rest, then "rough guide" only where confidence is low', () => {
  const row = { shape: 'rate', rate_min: 40, rate_max: 40, flat_add: 20, temp_ref: 'beef.joint.hot_oven' };
  const line = (confidence) => text(CS.timingLines(LINE_TEMPS, { ...row, confidence }, 2, null, [row], 'beef')[0]);
  assert.strictEqual(line('medium'), 'start checking at 1h15m · about 1h40m in all · rest 15–20m');
  assert.strictEqual(line('high'), 'start checking at 1h15m · about 1h40m in all · rest 15–20m');
  assert.strictEqual(line('low'), 'start checking at 1h15m · about 1h40m in all · rest 15–20m · rough guide');
  const bare = { ...row, temp_ref: 'ham.gammon.roasted', confidence: 'low' };
  assert.strictEqual(text(CS.timingLines(LINE_TEMPS, bare, 2, null, [bare], 'ham')[0]),
    'start checking at 1h15m · about 1h40m in all · rough guide', 'no sourced rest, none shown');
});

test('a well-done-only total names its level, and an untimed row says go by the probe', () => {
  const leg = { shape: 'rate', rate_min: 60, rate_max: 70, flat_add: 30, check_from_per_kg: 40,
                total_for: 'well_done', temp_ref: 'pork.joint.hot_oven', confidence: 'medium' };
  assert.strictEqual(text(CS.timingLines(LINE_TEMPS, leg, 2.4, 'medium', [leg], 'pork')[0]),
    'start checking at 1h35m · about 2h55m – 3h20m for well done · rest 15m');
  const breast = { shape: 'disputed', temp_ref: null, confidence: 'low' };
  assert.strictEqual(text(CS.timingLines(LINE_TEMPS, breast, 2, null, [breast], 'lamb')[0]),
    'no reliable time yet · go by the probe');
});

test('a timing line breaks only after a dot, never before one', () => {
  const row = { shape: 'rate', rate_min: 40, rate_max: 40, flat_add: 20, temp_ref: 'beef.joint.hot_oven', confidence: 'low' };
  const html = CS.timingLines(LINE_TEMPS, row, 2, null, [row], 'beef')[0];
  assert.ok(!/ ·/.test(html), 'a plain space before a dot lets the line start with it');
  assert.strictEqual((html.match(/\u00a0· /g) || []).length, 3);
});

test('a number keeps its unit on oven and band lines', () => {
  assert.strictEqual(CS.keepUnits('220°C fan, uncovered, for last 20–30 min'),
    '220°C fan, uncovered, for last 20–\u206030\u00a0min');
  assert.strictEqual(CS.keepUnits('timing measured on 4.5–5 kg birds'), 'timing measured on 4.5–\u20605\u00a0kg birds');
  assert.strictEqual(CS.keepUnits('Legs: covered, 130°C fan for 1h'), 'Legs: covered, 130°C fan for 1h');
});

test('a jointed row puts the rest on its crown line', () => {
  const temps = { poultry: { crown: { out_at: { hot_oven: [68, 68] }, rest: { chicken: 15 } } } };
  const row = { shape: 'parts', confidence: 'medium',
    temp_ref: { breast: 'poultry.crown.hot_oven', legs: 'x' },
    parts: [{ part: 'crown', check_from: 30, total_min: 40, total_max: 50 },
            { part: 'legs', when: 'in with the crown', total_min: 50, total_max: 55, confidence: 'low' }] };
  const lines = CS.timingLines(temps, row, 1.8, null, [row], 'chicken').map(text);
  assert.deepStrictEqual(lines, [
    'crown: start checking at 30m · about 40m – 50m in all · rest 15m',
    'legs: in with the crown · about 50m – 55m in all · rough guide']);
});

test('a breast taken out below 70°C says how long it must hold', () => {
  const temps = { poultry: { breast_held_65: { out_at: { hot_oven: [63, 63] },
    rests_to: [66, 68], held: 'held 65°C+ for 10 min', rest: { cockerel: 30 } } } };
  const ref = 'poultry.breast_held_65.hot_oven';
  assert.deepStrictEqual(CS.tempLines(temps, ref, null),
    [{ who: '', act: 'out at 63°C', rest: ' → rest to 66–68°C, held 65°C+ for 10 min' }]);
  const row = { shape: 'total', total_min: 80, total_max: 95, confidence: 'low', temp_ref: ref };
  assert.match(CS.timingLines(temps, row, 3.5, null, [row], 'cockerel').map(text).join(' '),
    /rest 30m.*rough guide/);
});

test('the doneness buttons are only the levels the animal has', () => {
  const beef = [{ temp_ref: 'beef.joint.hot_oven' }, { temp_ref: 'slow_cooked' }, { temp_ref: null }];
  assert.deepStrictEqual(CS.levelsFor(TEMPS, beef), ['rare', 'medium_rare', 'well_done']);
  assert.deepStrictEqual(CS.levelsFor(TEMPS, [{ temp_ref: 'poultry.whole.hot_oven' }]), []);
});

test('proteinOrder is alphabetical by label', () => {
  assert.deepStrictEqual(CS.proteinOrder({ b: { label: 'Venison' }, a: { label: 'Beef' } }), ['a', 'b']);
});

test('a link fills in its weight, and a bad one is ignored', () => {
  const at = (search) => CS.weightFrom(search, 0.3, 15);
  assert.strictEqual(at('?protein=turkey&weight=5'), 5);
  assert.strictEqual(at('?weight=3.5&protein=beef'), 3.5);
  ['', '?protein=turkey', '?weight=', '?weight=big', '?weight=5kg', '?weight=-5',
    '?weight=0.2', '?weight=16'].forEach((s) => assert.strictEqual(at(s), null, s));
});
