// Tests for assets/js/page-search.js: the search-for-anything box's ranking
// and grouping (#1050). No DOM required.
//
//   node --test
//
// Pinned: names first, then the kinds of word in the index's own order; a
// match is a prefix at a word boundary and never mid-word (#1052); a word no
// page carries is never offered; each result's link is one the index reads
// (assets/js/filter-state.js's grammar). The DOM half is not tested here.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const PS = require('../../assets/js/page-search.js');
const IS = require('../../assets/js/ingredient-search.js');
const FS = require('../../assets/js/filter-state.js');

/* A small food-shaped index: the shape food/search.json emits, with enough
   in it to exercise every rule. */
const FOOD = {
  home: '/helen-triages/food/',
  items_label: 'recipes',
  groups: [
    { kind: 'star', label: 'STAR INGREDIENT', param: 'star', field: 'star',
      values: ['beef', 'chocolate', 'duck', 'lamb', 'shellfish'] },
    { kind: 'mood', label: 'MOOD', param: 'tag', field: 'tags',
      values: ['bakes', 'dessert', 'soup', 'sweets'] },
    { kind: 'practicalities', label: 'PRACTICALITIES', param: 'tag', field: 'tags',
      values: ['festive', 'freezable', 'make-ahead'] },
    { kind: 'ingredient', label: 'HAS TO HAVE', param: 'ing', field: 'ing' }
  ],
  items: [
    { t: 'Chocolate mousse', u: '/helen-triages/food/recipes/chocolate-mousse/',
      star: [], tags: ['dessert', 'make-ahead'], ing: ['dark chocolate', 'eggs'] },
    { t: 'Chicken sorrel potato stew', u: '/helen-triages/food/recipes/chicken-sorrel-potato-stew/',
      star: ['poultry'], tags: ['soup'], ing: ['chicken thighs', 'sorrel', 'potatoes'] },
    { t: 'Duck à l’orange sanguine', u: '/helen-triages/food/recipes/duck-a-lorange-sanguine/',
      star: ['duck'], tags: ['showstopper'], ing: ['duck', 'blood oranges'] },
    { t: 'Lemony cavolo nero butter bean soup', u: '/helen-triages/food/recipes/lemony-cavolo-nero-butter-bean-soup/',
      star: ['greens', 'pulses'], tags: ['soup', 'freezable'], ing: ['cavolo nero', 'butter beans', 'lemon'] },
    { t: 'Sticky oxtail stew', u: '/helen-triages/food/recipes/sticky-oxtail-stew/',
      star: ['beef'], tags: [], ing: ['oxtail'] }
  ]
};

const groupKinds = (found) => found.groups.map((g) => g.kind);
const labelsOf = (found, kind) => found.groups.find((g) => g.kind === kind).results.map((r) => r.label);

// --- the two folds agree ---------------------------------------------------------

test('page-search folds text exactly as ingredient-search does', () => {
  // page-search.js carries its own copy of fold() so a recipe page need not
  // load the picker's module. A copy is only safe while this holds.
  ['Comté', 'five-spice', 'crème fraîche', 'Jägerita', 'plain']
    .forEach((s) => assert.strictEqual(PS.fold(s), IS.fold(s), s));
});

test('folding by character keeps every index where it was', () => {
  const s = 'Duck à l’orange';
  const f = PS.foldByCharacter(s);
  assert.strictEqual(f.length, s.length);
  assert.strictEqual(f, 'duck a l’orange');
});

// --- when it says nothing ----------------------------------------------------------

test('under two characters the search says nothing', () => {
  const s = PS.create(FOOD);
  assert.strictEqual(s.search(''), null);
  assert.strictEqual(s.search('c'), null);
  assert.strictEqual(s.search('  c '), null);
});

test('a query matching nothing is an empty answer, not silence', () => {
  const found = PS.create(FOOD).search('zzq');
  assert.ok(found, 'null means "close the dropdown"; a miss is a fact to show.');
  assert.deepStrictEqual(found.groups, []);
});

// --- names first, prefix and whole words only -------------------------------------

test('names come first, in title tiers', () => {
  const found = PS.create(FOOD).search('ch');
  assert.strictEqual(found.groups[0].kind, 'name');
  assert.strictEqual(found.groups[0].label, 'recipes');
  // "Chocolate mousse" and "Chicken ..." both START with ch (tier 1, in the
  // index's alphabetical order); nothing else has a word starting ch.
  assert.deepStrictEqual(labelsOf(found, 'name'),
    ['Chocolate mousse', 'Chicken sorrel potato stew']);
});

test('a word-start match outranks a title-start match only by tier, not by kind', () => {
  const found = PS.create(FOOD).search('so');
  // "Sticky ..." no; "sorrel" is a word in Chicken sorrel..., "soup" a word in
  // Lemony ... soup -- both tier 2, alphabetical.
  assert.deepStrictEqual(labelsOf(found, 'name'),
    ['Chicken sorrel potato stew', 'Lemony cavolo nero butter bean soup']);
});

test('a mid-word hit is never offered -- #1052 removed the substring fallback', () => {
  // "tail" is inside oxTAIL and prefixes no word anywhere -- no match at all.
  const tail = PS.create(FOOD).search('tail');
  assert.deepStrictEqual(tail.groups, []);

  // "ick" is inside chICKen and stICKy and prefixes neither -- also nothing.
  const ick = PS.create(FOOD).search('ick');
  assert.deepStrictEqual(ick.groups, []);

  // "st" finds both, because it prefixes "Sticky" and "stew".
  const st = PS.create(FOOD).search('st');
  assert.deepStrictEqual(labelsOf(st, 'name'),
    ['Sticky oxtail stew', 'Chicken sorrel potato stew']);
});

test('a multi-word query matches word for word, each one a prefix', () => {
  // Each typed word must prefix a whole word in the candidate (#1052): "chi"
  // prefixes "Chicken", "sor" prefixes "sorrel".
  const found = PS.create(FOOD).search('chi sor');
  assert.deepStrictEqual(labelsOf(found, 'name'), ['Chicken sorrel potato stew']);

  // "chi pie" -- "chi" prefixes "Chicken", but "pie" prefixes no word on the
  // card at all, so the AND fails and nothing matches.
  const miss = PS.create(FOOD).search('chi pie');
  assert.deepStrictEqual(miss.groups, []);
});

test('the highlight marks the run that begins a word, accents intact', () => {
  // hitOf directly, below MIN_QUERY_CHARS's search() gate, so a single
  // folded character ('à' -> 'a') can stand for the whole word it is.
  const original = 'Duck à l’orange sanguine';
  const folded = PS.foldByCharacter(original);
  const hit = PS.hitOf(folded, 'a');
  // "à" is its own word between "Duck" and "l’orange"; the highlight lands on
  // the ACCENTED character in the original string, not the folded plain "a".
  assert.deepStrictEqual(hit, [5, 6]);
  assert.strictEqual(original.slice(hit[0], hit[1]), 'à');

  // A real prefix match through search(), for the ordinary case: "sor"
  // prefixes "sorrel", mid-title.
  const found = PS.create(FOOD).search('sor');
  const chicken = found.groups.find((g) => g.kind === 'name').results
    .find((r) => r.label.indexOf('Chicken') === 0);
  const title = 'Chicken sorrel potato stew';
  const at = title.indexOf('sorrel');
  assert.deepStrictEqual(chicken.hit, [at, at + 3]);
  assert.strictEqual(chicken.label.slice(chicken.hit[0], chicken.hit[1]), 'sor');
});

// --- then the kinds of word, in the index's order ---------------------------------

test('word groups follow the names in the index\'s own order', () => {
  const found = PS.create(FOOD).search('d');
  assert.strictEqual(found, null, 'one letter is under the minimum');
  const du = PS.create(FOOD).search('du');
  assert.deepStrictEqual(groupKinds(du), ['name', 'star', 'ingredient']);
  assert.deepStrictEqual(labelsOf(du, 'star'), ['duck']);
  assert.deepStrictEqual(labelsOf(du, 'ingredient'), ['duck']);
});

test('a declared word no page carries is never offered', () => {
  // `lamb` and `shellfish` are declared stars with no recipe in this fixture;
  // `bakes` and `sweets` are declared moods nobody carries.
  const s = PS.create(FOOD);
  const la = s.search('lamb');
  assert.deepStrictEqual(la.groups, []);
  const sw = s.search('swe');
  assert.deepStrictEqual(sw.groups, []);
  // ...and a tag a page carries that is NOT declared (`showstopper`) is not a
  // mood either: the declared list is the vocabulary, the items only count.
  assert.deepStrictEqual(s.search('show').groups, []);
});

test('a group with no declared list is built from the pages, alphabetically', () => {
  const found = PS.create(FOOD).search('b');
  assert.strictEqual(found, null);
  const bu = PS.create(FOOD).search('bu');
  assert.deepStrictEqual(labelsOf(bu, 'ingredient'), ['butter beans']);
  const b = PS.create(FOOD).search('bl');
  assert.deepStrictEqual(labelsOf(b, 'ingredient'), ['blood oranges']);
});

test('a word is offered once however many pages carry it, with its count', () => {
  const found = PS.create(FOOD).search('sou');
  const soup = found.groups.find((g) => g.kind === 'mood').results[0];
  assert.strictEqual(soup.label, 'soup');
  assert.strictEqual(soup.count, 2);
});

// --- food's ingredients are the PICKER'S entries, not the recipes' text -- #1289 ---

/* The shape food/search.json gives the ingredient group: the picker's own
   vocabulary beside it. Small, but one of each thing the picker does to an
   entry -- an irregular plural folded per word, a whole-entry alias, a
   modifier stripped. */
const PICKER_VOCAB = {
  search: { family_button_min_chars: 3 },
  singulars: { potatoes: 'potato', cherries: 'cherry', eggs: 'egg', cloves: 'clove' },
  aliases: { carrots: 'carrot', 'sweet potatoes': 'sweet potato', 'garlic cloves': 'garlic' },
  modifiers: ['fresh', 'chopped'],
  stopwords: ['and', 'of']
};
const PLURALS = {
  home: '/helen-triages/food/',
  items_label: 'food',
  groups: [
    { kind: 'ingredient', label: 'Has to have', param: 'ing', field: 'ing', vocabulary: PICKER_VOCAB }
  ],
  items: [
    { t: 'Sweet potato curry', u: '/a/', ing: ['sweet potato', 'fresh garlic cloves', 'carrots'] },
    { t: 'Sweet potato wedges', u: '/b/', ing: ['sweet potatoes', 'sweetcorn', 'garlic'] },
    { t: 'Clafoutis', u: '/c/', ing: ['cherries', 'eggs', 'egg'] },
    { t: 'Cherry pie', u: '/d/', ing: ['cherry', 'carrot'] }
  ]
};
const ingredientsOf = (found) => found.groups.find((g) => g.kind === 'ingredient').results;

test('a plural and its singular are one word, counted once per page -- #1289', () => {
  const swee = ingredientsOf(PS.create(PLURALS, IS).search('swee'));
  assert.deepStrictEqual(swee.map((r) => r.label), ['sweet potato', 'sweetcorn']);
  assert.strictEqual(swee[0].count, 2);

  // One page lists "eggs" and "egg": one word, and that page counted once.
  const egg = ingredientsOf(PS.create(PLURALS, IS).search('eg'));
  assert.deepStrictEqual(egg.map((r) => [r.label, r.count]), [['egg', 1]]);
});

test('the word offered is the entry the index picker offers', () => {
  // What the dropdown hands to `?ing=` has to be a button the picker has, or
  // the index is left on a half-finished search (filters.js, applyQueryString).
  const picker = IS.create(PICKER_VOCAB);
  const master = picker.buildMasterList(PLURALS.items.flatMap((it) => it.ing));
  const s = PS.create(PLURALS, IS);
  ['swee', 'gar', 'car', 'cher', 'eg'].forEach((q) => {
    const offered = picker.search(q, master).results.map((r) => r.ing);
    assert.deepStrictEqual(ingredientsOf(s.search(q)).map((r) => r.label), offered, q);
  });
  // The modifier and the alias both went: three spellings, one garlic.
  assert.deepStrictEqual(ingredientsOf(s.search('gar')).map((r) => [r.label, r.count]), [['garlic', 2]]);
  assert.deepStrictEqual(s.search('fresh').groups, [], 'a stripped modifier names nothing');
});

test('a merged word still answers to the spelling that was merged away', () => {
  const s = PS.create(PLURALS, IS);
  // Labelled "cherries" (first alphabetically, as in the picker's pool); the
  // singular typed in full prefixes no word of that label and must still find it.
  assert.deepStrictEqual(ingredientsOf(s.search('cherry')).map((r) => r.label), ['cherries']);
  // Labelled "sweet potato"; the plural typed in full finds it too.
  assert.deepStrictEqual(ingredientsOf(s.search('potatoes')).map((r) => r.label), ['sweet potato']);
  assert.deepStrictEqual(ingredientsOf(s.search('carrots')).map((r) => r.label), ['carrot']);
});

test('a word found through its merged spelling has the shared stem marked', () => {
  const s = PS.create(PLURALS, IS);
  const marked = (q) => ingredientsOf(s.search(q)).map((r) => [r.label, r.hit && r.label.slice(r.hit[0], r.hit[1])]);
  // What was typed is not in the label; the stem the two share is.
  assert.deepStrictEqual(marked('potatoes'), [['sweet potato', 'potato']]);
  assert.deepStrictEqual(marked('cherry'), [['cherries', 'cherr']]);
  assert.deepStrictEqual(marked('carrots'), [['carrot', 'carrot']]);
  // Across words, and never ending on the space between them.
  assert.deepStrictEqual(marked('sweet potatoes'), [['sweet potato', 'sweet potato']]);
  // A stripped modifier in front of the query: the stem is the other word's.
  assert.deepStrictEqual(marked('fresh gar'), [['garlic', 'gar']]);
  // A label that matched as typed is marked as it always was.
  assert.deepStrictEqual(marked('swee')[0], ['sweet potato', 'swee']);
  // Nothing shared from a word start is no mark, not a guess.
  assert.strictEqual(PS.stemHitOf('garlic', 'fresh'), null);
  assert.strictEqual(PS.stemHitOf('potato', 'p'), null);
});

test('without the picker, or without a vocabulary, every value is its own word', () => {
  // Fails open: with ingredient-search.js not loaded the dropdown is
  // unmerged, not empty.
  const bare = ingredientsOf(PS.create(PLURALS).search('swee'));
  assert.deepStrictEqual(bare.map((r) => r.label), ['sweet potato', 'sweet potatoes', 'sweetcorn']);
  // And a group with no vocabulary is untouched even when the picker is there
  // -- the drinks' words are a declared list already.
  const plain = { home: '/x/', items_label: 'x', items: PLURALS.items,
    groups: [{ kind: 'ingredient', label: 'Has to have', param: 'ing', field: 'ing' }] };
  assert.deepStrictEqual(ingredientsOf(PS.create(plain, IS).search('swee')).map((r) => r.label),
    ['sweet potato', 'sweet potatoes', 'sweetcorn']);
});

// --- every link is one the index reads -------------------------------------------

test('a word\'s link carries the parameter the index grammar reads', () => {
  const found = PS.create(FOOD).search('make');
  const tag = found.groups.find((g) => g.kind === 'practicalities').results[0];
  assert.strictEqual(tag.href, '/helen-triages/food/?tag=make-ahead#results');
  // What a browser hands the index as location.search: the query, no hash.
  const query = tag.href.slice(tag.href.indexOf('?'), tag.href.indexOf('#'));
  assert.deepStrictEqual(FS.parseQuery(query).tag, ['make-ahead']);

  const ing = PS.create(FOOD).search('cavolo').groups.find((g) => g.kind === 'ingredient').results[0];
  assert.strictEqual(ing.href, '/helen-triages/food/?ing=cavolo%20nero#results');
  assert.deepStrictEqual(FS.parseQuery('?ing=cavolo%20nero').ing, ['cavolo nero']);
});

test('a filtered link lands on the results, a page link on the page', () => {
  // Every word's link ends in the fragment both indexes put on their count
  // line (#1050); a recipe's own link is the page and carries none.
  const s = PS.create(FOOD);
  const found = s.search('ch');
  found.groups.forEach((g) => g.results.forEach((r) => {
    if (g.kind === 'name') assert.ok(!/#/.test(r.href), r.href);
    else assert.ok(r.href.endsWith(s.RESULTS_FRAGMENT), r.href);
  }));
});

test('every group\'s parameter is a KIND filter-state.js knows', () => {
  const s = PS.create(FOOD);
  s.groups.forEach((g) => {
    assert.ok(FS.KINDS.indexOf(g.param) !== -1,
      `${g.kind} links with ?${g.param}=, which the index would ignore.`);
  });
});

// --- the caps are stated ----------------------------------------------------------

test('a long list is capped and the cap is stated', () => {
  const many = {
    home: '/x/', items_label: 'recipes', groups: [],
    items: Array.from({ length: 10 }, (_, i) => ({ t: 'Tart number ' + i, u: '/x/' + i + '/' }))
  };
  const found = PS.create(many).search('tart');
  assert.strictEqual(found.groups[0].results.length, PS.ITEM_CAP);
  assert.strictEqual(found.groups[0].hidden, 10 - PS.ITEM_CAP);
});

test("the names' \"+N more\" is the index's own name search for what was typed", () => {
  const many = {
    home: '/x/', items_label: 'I know what I want', groups: [],
    items: Array.from({ length: 10 }, (_, i) => ({ t: 'Tart number ' + i, u: '/x/' + i + '/' }))
  };
  const found = PS.create(many).search('tart nu');
  assert.strictEqual(found.groups[0].moreHref, '/x/?q=tart%20nu#results');
  assert.deepStrictEqual(FS.parseName('?q=tart%20nu'), 'tart nu');
});

test('a group of words carries the words it holds back, for "+N more" to show', () => {
  const words = Array.from({ length: PS.WORD_CAP + 3 }, (_, i) => 'sour ' + i);
  const data = {
    home: '/x/', items_label: 'x',
    groups: [{ kind: 'mood', label: 'MOOD', param: 'tag', field: 'tags', values: words }],
    items: [{ t: 'Anything', u: '/x/a/', tags: words }]
  };
  const mood = PS.create(data).search('sour').groups.find((g) => g.kind === 'mood');
  assert.strictEqual(mood.results.length, PS.WORD_CAP);
  assert.strictEqual(mood.hidden, 3);
  assert.deepStrictEqual(mood.rest.map((r) => r.label), words.slice(PS.WORD_CAP));
  assert.strictEqual(mood.moreHref, undefined);
});

// --- a drinks-shaped index works the same way ---------------------------------------

test('the drinks index: one mood list, two groups, card ingredients', () => {
  const DRINKS = {
    home: '/helen-triages/cocktails/',
    items_label: 'drinks',
    groups: [
      { kind: 'mood', label: 'Mood', param: 'mood', field: 'moods', values: ['sharp', 'nightcap'] },
      { kind: 'hassle', label: 'Hassle', param: 'mood', field: 'moods', values: ['no juicing', 'on fire'] },
      { kind: 'ingredient', label: 'Has to have', param: 'ing', field: 'ing' }
    ],
    items: [
      { t: 'Negroni', u: '/helen-triages/cocktails/recipes/negroni/',
        moods: ['no juicing', 'aperitivo'], ing: ['gin', 'sweet vermouth', 'Campari'] },
      { t: 'Sazerac', u: '/helen-triages/cocktails/recipes/sazerac/',
        moods: ['strong brown drink', 'nightcap', 'no juicing'], ing: ['rye', 'cognac', 'absinthe'] }
    ]
  };
  const s = PS.create(DRINKS);
  const no = s.search('no');
  assert.deepStrictEqual(groupKinds(no), ['hassle']);
  assert.strictEqual(no.groups[0].results[0].href, '/helen-triages/cocktails/?mood=no%20juicing#results');
  const ni = s.search('nigh');
  assert.deepStrictEqual(groupKinds(ni), ['mood']);
  const ca = s.search('camp');
  assert.deepStrictEqual(labelsOf(ca, 'ingredient'), ['Campari']);
  assert.strictEqual(ca.groups[0].results[0].href, '/helen-triages/cocktails/?ing=Campari#results');
  // "roni" is inside Negroni and prefixes no word in it: no match (#1052).
  assert.deepStrictEqual(s.search('roni').groups, []);
});

test('page-search splits a plural exactly as list-view does', () => {
  const LV = require('../../assets/js/list-view.js');
  ['cookies', 'berries', 'tomatoes', 'peaches', 'peas', 'pies', 'as', 'swiss',
    'cookie', 'glasses', 'boxes', ''].forEach((w) => {
    assert.deepStrictEqual(PS.singularsOf(w), LV.singularsOf(w), w);
  });
});

test('a plural finds the name that carries its singular -- #1530', () => {
  assert.strictEqual(PS.nameTierOf('chocolate chip cookie', 'cookies'), 2);
  assert.strictEqual(PS.nameTierOf('chocolate chip cookie', 'chip cookies'), 2);
  assert.strictEqual(PS.nameTierOf('peach melba', 'peas'), 0);
  assert.deepStrictEqual(PS.nameHitOf('chocolate chip cookie', 'cookies'), [15, 21]);
  assert.deepStrictEqual(PS.nameHitOf('chocolate chip cookie', 'chip cookies'), [15, 21]);
  const s = PS.create({ home: '/food/', items_label: 'recipes', groups: [],
    items: [{ t: 'Giant Cookie', u: '/food/giant-cookie/' }, { t: 'Cooked Ham', u: '/food/ham/' }] });
  const names = s.search('cookies').groups[0].results;
  assert.deepStrictEqual(names.map((r) => [r.label, r.hit]), [['Giant Cookie', [6, 12]]]);
});
