// HTF.lists (assets/js/shortlists-store.js): food's named shortlists and its
// menu, their backup, and the one place their storage keys live. MANUAL §8.9.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { makePage, load } = require('./stub-dom.js');

const plain = (value) => JSON.parse(JSON.stringify(value));
// The store runs in its own realm, so its arrays are compared as plain data.
const same = (actual, expected, message) => assert.deepStrictEqual(plain(actual), plain(expected), message);

function storage(initial) {
  const store = Object.assign(Object.create(null), initial);
  return {
    getItem: (key) => (key in store ? store[key] : null),
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: (key) => { delete store[key]; },
    clear: () => { throw new Error('localStorage.clear() wipes every site on the origin'); },
    keys: () => Object.keys(store).sort(),
    read: (key) => store[key]
  };
}

// `old` is the build's { slug: old portions } for recipes that moved to makes:.
function boot(initial, site, old) {
  const store = storage(initial);
  const page = makePage({ 'base-url': '/', 'site-key': site || 'food', 'old-portions': JSON.stringify(old || {}) });
  page.localStorage = store;
  load(['assets/js/assets.js', 'assets/js/shortlists-store.js'], page);
  return { lists: page.HTF.lists, core: page.HTF.lists.core, store };
}

const KEY = 'htf-lists-food-v2';
const ASIDE = 'htf-lists-aside-food-v1';

// A state with lists `names`, each holding `slugs`.
function seeded(core, names, slugs) {
  let s = core.empty();
  for (const name of names) {
    s = core.create(s, name).state;
    for (const slug of slugs || []) s = core.add(s, name, { slug, title: slug.toUpperCase(), portions: 4 });
  }
  return s;
}

const slugsOf = (state, name) => state.lists.find((l) => l.name === name).recipes.map((r) => r.slug);

// --- the shape -------------------------------------------------------------------

test('the stored shape is the backup shape, in the order of the file', () => {
  const { core } = boot();
  let s = seeded(core, ['starters', 'mains'], ['a', 'b']);
  s = core.setCook(s, 'mains', 'b', true);
  s = core.setCrossedOut(s, 'mains', 'a', true);
  s = core.setOnMenu(s, 'starters', false);
  s = core.setMenuName(s, 'christmas eve');
  same(plain(s), {
    version: 1,
    menu: { name: 'christmas eve', show_list_names: true },
    lists: [
      { name: 'starters', on_menu: false, recipes: [
        { slug: 'a', title: 'A', portions: 4 }, { slug: 'b', title: 'B', portions: 4 }] },
      { name: 'mains', on_menu: true, recipes: [
        { slug: 'a', title: 'A', portions: 4, crossed_out: true },
        { slug: 'b', title: 'B', portions: 4, cook: true }] }
    ]
  }, 'a state should be exactly { version, menu, lists }, each list its name, on_menu and recipes');
  same(JSON.parse(core.toText(s)), plain(s), 'the backup text should be the state itself, as JSON');
});

// --- names -----------------------------------------------------------------------

test('a new list keeps its trimmed name, starts empty and is on the menu', () => {
  const { core } = boot();
  const made = core.create(core.empty(), '  Christmas   starters  ');
  assert.strictEqual(made.error, undefined, 'a good name should be accepted');
  assert.strictEqual(made.name, 'Christmas starters', 'the name should be trimmed and its spaces collapsed');
  same(plain(made.state.lists), [{ name: 'Christmas starters', on_menu: true, recipes: [] }]);
});

test('an empty or all-space name is refused and nothing is made', () => {
  const { core } = boot();
  for (const name of ['', '   ', null]) {
    const made = core.create(core.empty(), name);
    assert.strictEqual(made.error, 'empty', `"${name}" should be refused as empty`);
    assert.strictEqual(made.state.lists.length, 0, 'and no list should be made');
  }
});

test('a typed name already in use is refused, whatever the case, and nothing is made', () => {
  const { core } = boot();
  const s = core.create(core.empty(), 'Lemons').state;
  for (const name of [' lemons ', 'LEMONS', 'Lemons']) {
    const second = core.create(s, name);
    assert.strictEqual(second.error, 'clash', `a second list typed as "${name}" should be refused, as a rename to it is`);
    assert.strictEqual(second.name, undefined, 'and given no numbered name: only lists arriving in a batch take one');
    same(second.state.lists.map((l) => l.name), ['Lemons'], 'and no list should be made');
  }
});

test('lists arriving in a batch take a number, which never exceeds the longest name allowed', () => {
  const { core } = boot();
  const long = 'x'.repeat(core.NAME_MAX);
  const here = seeded(core, ['Lemons', 'lemons (2)', long]);
  const out = core.bringIn(here, seeded(core, ['LEMONS', long]), false);
  assert.strictEqual(out.names[0], 'LEMONS (3)', 'a third "lemons" should take "(3)", past the "(2)" already here');
  assert.ok(out.names[1].endsWith(' (2)'), `the number should be kept on a long name, got "${out.names[1]}"`);
  assert.ok(out.names[1].length <= core.NAME_MAX, 'and the name cut to make room for it');
});

test('a rename to another list\'s name is refused; to its own name in new capitals is not', () => {
  const { core } = boot();
  const s = seeded(core, ['Lemons', 'Limes']);
  assert.strictEqual(core.rename(s, 'Limes', 'lemons').error, 'clash', 'two lists may not share a name');
  const same = core.rename(s, 'Limes', 'LIMES');
  assert.strictEqual(same.error, undefined, 'a list should be free to change its own capitals');
  assert.strictEqual(same.state.lists[1].name, 'LIMES');
  assert.strictEqual(core.rename(s, 'Limes', '  ').error, 'empty', 'an empty name should be refused');
});

test('deleting a list takes only that list', () => {
  const { core } = boot();
  const s = core.remove(seeded(core, ['a list', 'b list', 'c list'], ['x']), 'B LIST');
  same(s.lists.map((l) => l.name), ['a list', 'c list'], 'the named list should go and the rest stay in order');
});

test('lists reorder, and a place past either end is the end', () => {
  const { core } = boot();
  const s = seeded(core, ['one', 'two', 'three']);
  same(core.moveList(s, 'three', 0).lists.map((l) => l.name), ['three', 'one', 'two']);
  same(core.moveList(s, 'one', 99).lists.map((l) => l.name), ['two', 'three', 'one']);
  same(core.moveList(s, 'two', -5).lists.map((l) => l.name), ['two', 'one', 'three']);
});

// --- recipes on a list -------------------------------------------------------------

test('a recipe is added once, at the end, unticked', () => {
  const { core } = boot();
  let s = seeded(core, ['mains'], ['a']);
  s = core.add(s, 'mains', { slug: 'b', title: 'Bee', portions: 6 });
  s = core.add(s, 'mains', { slug: 'a', title: 'A again', portions: 99 });
  same(plain(s.lists[0].recipes),
    [{ slug: 'a', title: 'A', portions: 4 }, { slug: 'b', title: 'Bee', portions: 6 }],
    'a recipe already on the list should be left as it is, and a new one go last');
});

test('ticking "cook" changes the tick and never the order', () => {
  const { core } = boot();
  let s = seeded(core, ['mains'], ['a', 'b', 'c']);
  s = core.setCook(s, 'mains', 'c', true);
  s = core.setCook(s, 'mains', 'a', true);
  same(slugsOf(s, 'mains'), ['a', 'b', 'c'], 'ticking never moves anything');
  same(s.lists[0].recipes.map((r) => r.cook === true), [true, false, true]);
  s = core.setCook(s, 'mains', 'a', false);
  assert.strictEqual('cook' in s.lists[0].recipes[0], false, 'an unticked recipe should carry no cook flag at all');
});

test('crossing out keeps the recipe where it is, with its tick and portions, and putting back restores it', () => {
  const { core } = boot();
  let s = seeded(core, ['mains'], ['a', 'b']);
  s = core.setCook(s, 'mains', 'a', true);
  s = core.setPortions(s, 'mains', 'a', 8);
  s = core.setCrossedOut(s, 'mains', 'a', true);
  same(plain(s.lists[0].recipes[0]),
    { slug: 'a', title: 'A', portions: 8, cook: true, crossed_out: true },
    'a crossed-out recipe should stay first, ticked and at 8');
  s = core.setCrossedOut(s, 'mains', 'a', false);
  same(plain(s.lists[0].recipes[0]), { slug: 'a', title: 'A', portions: 8, cook: true },
    '"put back" should give back exactly what was crossed out');
});

test('"remove n crossed out" takes every crossed-out recipe and no other', () => {
  const { core } = boot();
  let s = seeded(core, ['mains', 'sides'], ['a', 'b', 'c']);
  s = core.setCrossedOut(s, 'mains', 'a', true);
  s = core.setCrossedOut(s, 'mains', 'c', true);
  s = core.setCrossedOut(s, 'sides', 'a', true);
  s = core.dropCrossedOut(s, 'mains');
  same(slugsOf(s, 'mains'), ['b'], 'both crossed-out recipes should leave mains');
  same(slugsOf(s, 'sides'), ['a', 'b', 'c'], 'another list\'s crossed-out recipe should stay');
});

test('a recipe reorders within its list', () => {
  const { core } = boot();
  const s = seeded(core, ['mains'], ['a', 'b', 'c']);
  same(slugsOf(core.moveRecipe(s, 'mains', 'c', 0), 'mains'), ['c', 'a', 'b']);
  same(slugsOf(core.moveRecipe(s, 'mains', 'a', 1), 'mains'), ['b', 'a', 'c']);
});

test('portions are whole or half, at least a half and at most 99', () => {
  const { core } = boot();
  let s = seeded(core, ['mains'], ['a']);
  const at = (n) => core.setPortions(s, 'mains', 'a', n).lists[0].recipes[0].portions;
  assert.strictEqual(at(0.5), 0.5, 'half a batch is a real amount');
  assert.strictEqual(at(500), 99, 'an uncapped count prints nonsense, so 99 is the most');
  assert.strictEqual(at(0), 4, 'zero is no amount: the old number should stay');
  assert.strictEqual(at('abc'), 4, 'text is no amount: the old number should stay');
});

// --- moving between lists ------------------------------------------------------------

test('a move carries tick, portions and crossed-out, and lands at the end', () => {
  const { core } = boot();
  let s = seeded(core, ['ideas'], ['a', 'b', 'c']);
  s = core.create(s, 'mains').state;
  s = core.add(s, 'mains', { slug: 'z', title: 'Z', portions: 2 });
  s = core.setCook(s, 'ideas', 'a', true);
  s = core.setPortions(s, 'ideas', 'a', 8);
  s = core.setCrossedOut(s, 'ideas', 'c', true);
  s = core.moveTo(s, 'ideas', ['c', 'a'], 'mains');
  same(slugsOf(s, 'ideas'), ['b'], 'the moved recipes should leave the list they came from');
  same(plain(s.lists[1].recipes), [
    { slug: 'z', title: 'Z', portions: 2 },
    { slug: 'c', title: 'C', portions: 4, crossed_out: true },
    { slug: 'a', title: 'A', portions: 8, cook: true }
  ], 'each should arrive after what was there, as it was');
});

test('where the target already holds the recipe, the target\'s copy stays', () => {
  const { core } = boot();
  let s = seeded(core, ['ideas', 'mains'], ['a']);
  s = core.setCook(s, 'ideas', 'a', true);
  s = core.setPortions(s, 'ideas', 'a', 12);
  s = core.setPortions(s, 'mains', 'a', 2);
  s = core.moveTo(s, 'ideas', ['a'], 'mains');
  same(slugsOf(s, 'ideas'), [], 'the recipe should still leave the list it was moved from');
  same(plain(s.lists[1].recipes), [{ slug: 'a', title: 'A', portions: 2 }],
    'and the target should keep its own copy, unticked at 2, not take the moved one');
});

test('a move to the same list, or to a list that is not there, changes nothing', () => {
  const { core } = boot();
  const s = seeded(core, ['ideas'], ['a', 'b']);
  same(plain(core.moveTo(s, 'ideas', ['a'], 'ideas')), plain(s));
  same(plain(core.moveTo(s, 'ideas', ['a'], 'nowhere')), plain(s),
    'a recipe must never be taken off a list with nowhere to land');
});

test('a recipe knows every list it is on', () => {
  const { core } = boot();
  let s = seeded(core, ['one', 'two', 'three']);
  s = core.add(s, 'one', { slug: 'a' });
  s = core.add(s, 'three', { slug: 'a' });
  same(core.listsWith(s, 'a'), ['one', 'three']);
  same(core.listsWith(s, 'b'), []);
});

// --- the menu -----------------------------------------------------------------------

test('the menu has a name that can be typed over and a switch for list names', () => {
  const { core } = boot();
  let s = core.setMenuName(core.empty(), '  christmas   eve ');
  assert.strictEqual(s.menu.name, 'christmas eve');
  assert.strictEqual(s.menu.show_list_names, true, 'list names should show until switched off');
  s = core.setShowListNames(s, false);
  assert.strictEqual(s.menu.show_list_names, false);
  assert.strictEqual(core.setMenuName(s, '').menu.name, '', 'the name can be cleared');
});

// --- backup and bring in --------------------------------------------------------------

test('a backup survives a round trip, a recipe the site lacks included', () => {
  const { core } = boot();
  let s = seeded(core, ['starters', 'mains'], ['a', 'b']);
  s = core.add(s, 'mains', { slug: 'a-draft-from-the-laptop', title: 'A Draft from the Laptop', portions: 6 });
  s = core.setCook(s, 'mains', 'a-draft-from-the-laptop', true);
  s = core.setCrossedOut(s, 'starters', 'b', true);
  s = core.setMenuName(s, 'boxing day');
  s = core.setShowListNames(s, false);
  const read = core.fromText(core.toText(s));
  assert.strictEqual(read.error, undefined, 'a backup the store wrote should read back');
  same(plain(read.state), plain(s),
    'everything should come back as it went out: the store never knows which recipes a site has, so it cannot drop one');
});

test('"add to what\'s here" puts incoming lists at the end, numbers a clashing name and keeps the menu here', () => {
  const { core } = boot();
  let here = seeded(core, ['starters', 'mains'], ['a']);
  here = core.setMenuName(here, 'mine');
  let incoming = seeded(core, ['Mains', 'puddings'], ['b']);
  incoming = core.setMenuName(incoming, 'theirs');
  const out = core.bringIn(here, incoming, false);
  same(out.state.lists.map((l) => l.name), ['starters', 'mains', 'Mains (2)', 'puddings'],
    'incoming lists should follow the ones here, and a clashing name become "name (2)"');
  same(out.names, ['Mains (2)', 'puddings'], 'the caller is told the names they were given');
  assert.strictEqual(out.state.menu.name, 'mine', 'adding should leave the menu\'s name as it is here');
  same(slugsOf(out.state, 'mains'), ['a'], 'and never merge into the list of the same name');
});

test('"replace what\'s here" leaves only the backup, and takes the menu name and switch from it', () => {
  const { core } = boot();
  const here = core.setMenuName(seeded(core, ['starters', 'mains'], ['a']), 'mine');
  let incoming = seeded(core, ['puddings'], ['b']);
  incoming = core.setShowListNames(core.setMenuName(incoming, 'theirs'), false);
  const out = core.bringIn(here, incoming, true);
  same(out.state.lists.map((l) => l.name), ['puddings']);
  same(plain(out.state.menu), { name: 'theirs', show_list_names: false });
});

test('bad text says what is wrong and reads as nothing', () => {
  const { core } = boot();
  const cases = [
    ['', /box is empty/],
    ['   ', /box is empty/],
    ['{"version":1,"lists":[', /does not hold a backup/],
    ['hello', /does not hold a backup/],
    ['{"version":2,"lists":[]}', /not a shortlists backup/],
    ['{"version":1}', /not a shortlists backup/],
    ['[1,2]', /not a shortlists backup/],
    ['{"version":1,"lists":[{"name":"ok","recipes":[]},{"recipes":[]}]}', /List 2 in the box has no name/],
    ['{"version":1,"lists":[{"name":"mains","recipes":[{"slug":"Not A Slug!"}]}]}', /“mains” has a recipe without a usable slug/],
    ['{"version":1,"lists":[{"name":"mains","recipes":[{"title":"no slug"}]}]}', /“mains” has a recipe without a usable slug/]
  ];
  for (const [text, message] of cases) {
    const read = core.fromText(text);
    assert.match(read.error || '', message, `${JSON.stringify(text)} should be refused, saying what is wrong`);
    assert.strictEqual(read.state, undefined, 'and a refused backup should carry no state to bring in');
  }
});

test('a pasted backup that names a recipe twice on a list keeps it once', () => {
  const { core } = boot();
  const read = core.fromText('{"version":1,"lists":[{"name":"mains","recipes":[{"slug":"a","portions":2},{"slug":"a","portions":9}]}]}');
  same(plain(read.state.lists[0].recipes), [{ slug: 'a', title: '', portions: 2 }], 'the first should win');
});

test('a list brought in with no on_menu is on the menu, and one with no portions takes the recipe\'s own', () => {
  const { core } = boot();
  const read = core.fromText('{"version":1,"lists":[{"name":"mains","recipes":[{"slug":"a"}]}]}');
  assert.strictEqual(read.state.lists[0].on_menu, true);
  assert.strictEqual('portions' in read.state.lists[0].recipes[0], false,
    'no portions means "however many the recipe makes", which only a page with the recipe knows');
});

// --- storage -------------------------------------------------------------------------

test('lists are kept in one key and read back by a fresh page', () => {
  const first = boot();
  first.lists.create('mains');
  first.lists.add('mains', { slug: 'a', title: 'A', portions: 4 });
  first.lists.setCook('mains', 'a', true);
  same(first.store.keys(), [KEY], 'everything about the lists should be in the one key');
  const second = boot({ [KEY]: first.store.read(KEY) });
  same(plain(second.lists.all()),
    [{ name: 'mains', on_menu: true, recipes: [{ slug: 'a', title: 'A', portions: 4, cook: true }] }]);
});

test('shopping ticks, the costs switch and the open list are kept apart and are in no backup', () => {
  const { lists, store } = boot();
  lists.create('mains');
  lists.aside.setCosts(true);
  lists.aside.setTicked('butter', true);
  lists.aside.setOpen('mains');
  same(store.keys(), [ASIDE, KEY]);
  assert.doesNotMatch(lists.text(), /butter|costs|open/, 'a backup should hold the lists and the menu only');
  const again = boot({ [KEY]: store.read(KEY), [ASIDE]: store.read(ASIDE) });
  assert.strictEqual(again.lists.aside.costs(), true, 'the costs switch should be remembered');
  same(again.lists.aside.ticked(), ['butter']);
  assert.strictEqual(again.lists.aside.open(), 'mains');
});

test('costs are off until switched on', () => {
  assert.strictEqual(boot().lists.aside.costs(), false, 'costs should be off by default');
});

test('a damaged key reads as no lists, and one bad list costs only itself', () => {
  same(plain(boot({ [KEY]: '{not json' }).lists.all()), []);
  same(plain(boot({ [KEY]: '"text"' }).lists.all()), []);
  const mixed = JSON.stringify({ version: 1, lists: [null, { name: '' }, { name: 'good', recipes: [{ slug: 'a' }, { slug: '!!' }, 7] }] });
  same(plain(boot({ [KEY]: mixed }).lists.all()),
    [{ name: 'good', on_menu: true, recipes: [{ slug: 'a', title: '' }] }],
    'the good list and its good recipe should be kept');
});

test('a store that cannot write still works for the visit', () => {
  const store = storage();
  store.setItem = () => { throw new Error('QuotaExceededError'); };
  const page = makePage({ 'base-url': '/', 'site-key': 'food' });
  page.localStorage = store;
  load(['assets/js/assets.js', 'assets/js/shortlists-store.js'], page);
  page.HTF.lists.create('mains');
  same(page.HTF.lists.all().map((l) => l.name), ['mains']);
});

// --- first load after an older version ---------------------------------------------------

const SINGLE = {
  'htf-shortlist-food-v1': JSON.stringify(['/food/recipes/dal/', '/food/drafts/1-rewrite/turkey/', '/food/recipes/scones/']),
  'htf-shortlist-portions-food-v2': JSON.stringify({ '/food/recipes/dal/': 6, '/food/drafts/1-rewrite/turkey/': 16 }),
  'htf-shortlist-batches-food-v1': JSON.stringify({ '/food/recipes/scones/': 2 }),
  'htf-shortlist-ticked-food-v1': JSON.stringify(['butter', 'plain flour'])
};

test('today\'s single shortlist becomes a list called "Shortlist", in order, with its numbers', () => {
  const { lists, store } = boot(SINGLE);
  same(plain(lists.all()), [{ name: 'Shortlist', on_menu: true, recipes: [
    { slug: 'dal', title: '', portions: 6, cook: true },
    { slug: 'turkey', title: '', portions: 16, cook: true },
    { slug: 'scones', title: '', portions: 2, cook: true }
  ] }], 'every recipe should come over by its slug, at its saved portions or batches, ticked to cook: the single list was its own shopping list');
  same(store.keys(), [ASIDE, KEY], 'and the old keys should be gone once the new one is written');
  same(lists.aside.ticked(), ['butter', 'plain flour'], 'the shopping ticks should come over too');
});

test('a single-shortlist recipe with no saved number carries none, so it takes its own', () => {
  const { lists } = boot({ 'htf-shortlist-food-v1': JSON.stringify(['/food/recipes/dal/']) });
  same(plain(lists.all()[0].recipes), [{ slug: 'dal', title: '', cook: true }]);
});

test('an older number for a recipe that moved to makes: is divided once (#1561)', () => {
  const { lists, store } = boot(SINGLE, 'food', { turkey: 8 });
  const turkey = lists.all()[0].recipes[1];
  same(plain(turkey), { slug: 'turkey', title: '', portions: 2, cook: true, in_batches: true },
    '16 portions of a turkey that served 8 should be 2 turkeys, marked as counting batches');
  const again = boot({ [KEY]: store.read(KEY) }, 'food', { turkey: 8 });
  assert.strictEqual(again.lists.all()[0].recipes[1].portions, 2, 'and never divided a second time');
});

test('a batches entry already counts batches and is not divided', () => {
  const { lists } = boot({
    'htf-shortlist-food-v1': JSON.stringify(['/food/recipes/turkey/']),
    'htf-shortlist-portions-food-v2': JSON.stringify({ '/food/recipes/turkey/': 16 }),
    'htf-shortlist-batches-food-v1': JSON.stringify({ '/food/recipes/turkey/': 3 })
  }, 'food', { turkey: 8 });
  assert.strictEqual(lists.all()[0].recipes[0].portions, 3, 'the batches figure is the newer one and should be used as it is');
});

const NAMED_V1 = JSON.stringify({ next: 4, ticked: [], changed: [], lists: [
  { id: 'l2', name: 'christmas canapes', ticked: [], items: [
    { recipe: '/food/recipes/blinis/', portions: 2, cooking: true },
    { recipe: '/food/drafts/2-make/turkey/', portions: 8, cooking: false },
    { recipe: '/food/recipes/turkey/', portions: 8 }] },
  { id: 'l3', name: 'Shortlist', ticked: [], items: [{ recipe: '/food/recipes/dal/', portions: 1, made: true }] }
] });

test('named lists the reverted version left are converted and brought in after "Shortlist"', () => {
  const { lists, store } = boot(Object.assign({ 'htf-lists-food-v1': NAMED_V1 }, SINGLE), 'food', { turkey: 8, dal: 4 });
  const all = plain(lists.all());
  same(all.map((l) => l.name), ['Shortlist', 'christmas canapes', 'Shortlist (2)'],
    'the single list should come first, then the old named lists in their order, a clashing name numbered');
  same(all[1].recipes, [
    { slug: 'blinis', title: '', portions: 2, cook: true },
    { slug: 'turkey', title: '', portions: 1, in_batches: true }
  ], 'cooking becomes cook; a draft and its published self are one recipe; 8 portions of a turkey for 8 is one turkey');
  same(all[2].recipes, [{ slug: 'dal', title: '', portions: 1, in_batches: true }],
    'a number the old record marked as made should not be divided again');
  same(store.keys(), [ASIDE, KEY], 'the old keys should be removed by name, the reverted version\'s included');
});

test('an older version is brought in once, and never over lists already here', () => {
  const here = JSON.stringify({ version: 1, menu: { name: '', show_list_names: true }, lists: [{ name: 'mine', on_menu: true, recipes: [] }] });
  const { lists, store } = boot(Object.assign({ [KEY]: here }, SINGLE));
  same(lists.all().map((l) => l.name), ['mine'], 'lists already in the new key should be left exactly as they are');
  same(store.keys(), [KEY], 'and the stale old keys still removed by name');
});

test('where the new key cannot be written, the old keys are kept for next time', () => {
  const store = storage(SINGLE);
  store.setItem = () => { throw new Error('QuotaExceededError'); };
  const page = makePage({ 'base-url': '/', 'site-key': 'food' });
  page.localStorage = store;
  load(['assets/js/assets.js', 'assets/js/shortlists-store.js'], page);
  assert.strictEqual(page.HTF.lists.all()[0].name, 'Shortlist', 'the visit should still show the list');
  assert.ok(store.keys().includes('htf-shortlist-food-v1'),
    'a list must not be deleted from the only place it is saved: it cannot be recovered');
});

test('no cocktails key is ever touched, and nothing calls localStorage.clear()', () => {
  const cocktails = {
    'htf-shortlist-cocktails-v1': JSON.stringify(['/cocktails/recipes/negroni/']),
    'htf-shortlist-glasses-cocktails-v1': JSON.stringify({ '/cocktails/recipes/negroni/': 4 }),
    'htf-shortlist-ticked-cocktails-v1': JSON.stringify(['gin']),
    'another-site-key': 'rhubarb'
  };
  const { lists, store } = boot(Object.assign({ 'htf-lists-food-v1': NAMED_V1 }, cocktails, SINGLE));
  lists.create('mains');
  lists.remove('mains');
  for (const [key, value] of Object.entries(cocktails)) {
    assert.strictEqual(store.read(key), value, `${key} belongs to another site and should be exactly as it was`);
  }
});

test('on the cocktails site the store keeps to cocktails keys and removes nothing of food\'s', () => {
  const { lists, store } = boot(SINGLE, 'cocktails');
  lists.create('party');
  assert.ok(store.keys().includes('htf-shortlist-food-v1'), 'food\'s keys are not cocktails\' to remove');
  assert.ok(store.keys().includes('htf-lists-cocktails-v2'), 'and its own key is named for its own site');
});

// --- shopping ticks settle against what the menu buys ------------------------------------

test('a recipe whose amount changed since the list was last drawn has its lines unticked', () => {
  const { core } = boot();
  const keysOf = (slug) => ({ dal: ['lentils', 'onions'], scones: ['flour', 'butter'], pie: ['butter', 'apples'] }[slug]);
  const ticked = ['lentils', 'onions', 'flour', 'butter', 'apples', 'salt'];
  same(core.settleTicks({ dal: 4, scones: 1 }, ticked, { dal: 4, scones: 1 }, keysOf), ticked,
    'nothing changed, so every tick should stay');
  same(core.settleTicks({ dal: 4, scones: 1 }, ticked, { dal: 6, scones: 1 }, keysOf),
    ['flour', 'butter', 'apples', 'salt'], 'more dal should untick the dal\'s lines only');
  same(core.settleTicks({ dal: 4, scones: 1 }, ticked, { dal: 4 }, keysOf),
    ['lentils', 'onions', 'apples', 'salt'], 'a recipe taken off the menu should untick its lines');
  same(core.settleTicks({ dal: 4 }, ticked, { dal: 4, pie: 1 }, keysOf),
    ['lentils', 'onions', 'flour', 'salt'], 'and so should one newly on it');
  same(core.settleTicks(null, ticked, { dal: 9 }, keysOf), ticked,
    'ticks carried over from an older version have nothing to compare with and should be kept');
});
