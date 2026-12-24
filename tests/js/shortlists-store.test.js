// HTF.lists (assets/js/shortlists-store.js): named shortlists, their recipes
// and portions, and the one place their storage key lives. MANUAL §8.9.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { makePage, load } = require('./stub-dom.js');

const plain = (value) => JSON.parse(JSON.stringify(value));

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

function boot(initial, site) {
  const store = storage(initial);
  const page = makePage({ 'base-url': '/', 'site-key': site || 'food' });
  page.localStorage = store;
  load(['assets/js/assets.js', 'assets/js/shortlists-store.js'], page);
  return { lists: page.HTF.lists, core: page.HTF.lists.core, store };
}

const A = '/food/recipes/a/';
const B = '/food/recipes/b/';
const C = '/food/recipes/c/';

// --- names ---------------------------------------------------------------------

test('a new list keeps its trimmed name and starts empty', () => {
  const { core } = boot();
  const made = core.create(core.empty(), '  Christmas starters  ');
  assert.strictEqual(made.error, undefined, 'a good name is accepted');
  assert.deepStrictEqual(plain(made.state.lists),
    [{ id: made.id, name: 'Christmas starters', items: [], ticked: [] }]);
  assert.deepStrictEqual(plain(made.state.changed), []);
});

test('an empty or all-space name is refused, saying so', () => {
  const { core } = boot();
  for (const name of ['', '   ', null]) {
    const made = core.create(core.empty(), name);
    assert.strictEqual(made.error, 'empty', `"${name}" should be refused as empty`);
    assert.strictEqual(made.state.lists.length, 0, 'and nothing is made');
  }
});

test('a clashing name is refused whatever its case, for new lists and renames', () => {
  const { core } = boot();
  let s = core.create(core.empty(), 'Lemons').state;
  const other = core.create(s, 'Limes');
  s = other.state;
  assert.strictEqual(core.create(s, ' lemons ').error, 'clash', 'a new list may not repeat a name');
  assert.strictEqual(core.rename(s, other.id, 'LEMONS').error, 'clash', 'nor may a rename');
  assert.strictEqual(core.rename(s, other.id, 'limes').error, undefined,
    'a list may be renamed to its own name in another case');
  assert.strictEqual(core.rename(s, other.id, '  ').error, 'empty', 'a rename to nothing is refused');
});

test('ids are never reused, even after a delete', () => {
  const { core } = boot();
  let s = core.create(core.empty(), 'One').state;
  const firstId = s.lists[0].id;
  s = core.remove(s, firstId);
  const again = core.create(s, 'Two');
  assert.notStrictEqual(again.id, firstId, 'a deleted id must not come back on a new list');
});

// --- membership and portions -------------------------------------------------

test('ticking a recipe into a list sets its portions to the default given', () => {
  const { core } = boot();
  const made = core.create(core.empty(), 'Lemons');
  const s = core.setMember(made.state, made.id, A, true, 4);
  assert.deepStrictEqual(plain(s.lists[0].items), [{ recipe: A, portions: 4, cooking: false }]);
});

test('a recipe may be on several lists, each with its own portions', () => {
  const { core } = boot();
  let s = core.empty();
  const one = core.create(s, 'One'); s = one.state;
  const two = core.create(s, 'Two'); s = two.state;
  s = core.setMember(s, one.id, A, true, 4);
  s = core.setMember(s, two.id, A, true, 4);
  s = core.setPortions(s, two.id, A, 8);
  assert.deepStrictEqual(plain(core.listsWith(s, A)), [one.id, two.id]);
  assert.strictEqual(core.portions(s, one.id, A), 4, 'one list keeps its own number');
  assert.strictEqual(core.portions(s, two.id, A), 8, 'when the other changes');
});

test('unticking removes the recipe from that list only; ticking twice adds once', () => {
  const { core } = boot();
  let s = core.empty();
  const one = core.create(s, 'One'); s = one.state;
  const two = core.create(s, 'Two'); s = two.state;
  s = core.setMember(s, one.id, A, true, 4);
  s = core.setMember(s, one.id, A, true, 6);
  assert.strictEqual(s.lists[0].items.length, 1, 'a second tick must not add a second row');
  assert.strictEqual(core.portions(s, one.id, A), 4, 'nor reset its portions');
  s = core.setMember(s, two.id, A, true, 4);
  s = core.setMember(s, one.id, A, false);
  assert.deepStrictEqual(plain(core.listsWith(s, A)), [two.id]);
});

test('portions take halves, and nothing below a half or above 99', () => {
  const { core } = boot();
  const made = core.create(core.empty(), 'L');
  let s = core.setMember(made.state, made.id, A, true, 1);
  const cases = [[2.5, 2.5], [2.4, 2.5], [0, 0.5], [-3, 0.5], [500, 99], [NaN, 1], ['6', 6]];
  for (const [given, kept] of cases) {
    s = core.setPortions(s, made.id, A, given);
    assert.strictEqual(core.portions(s, made.id, A), kept, `setPortions(${given}) should keep ${kept}`);
  }
});

// --- order ---------------------------------------------------------------------

test('lists and their recipes keep the order given, and move one step or to a place', () => {
  const { core } = boot();
  let s = core.empty();
  const ids = ['One', 'Two', 'Three'].map((name) => {
    const made = core.create(s, name); s = made.state; return made.id;
  });
  s = core.moveList(s, ids[2], 0);
  assert.deepStrictEqual(plain(s.lists.map((l) => l.name)), ['Three', 'One', 'Two'], 'moved to the front');
  s = core.moveList(s, ids[2], 99);
  assert.deepStrictEqual(plain(s.lists.map((l) => l.name)), ['One', 'Two', 'Three'], 'past the end lands last');
});

// --- delete ---------------------------------------------------------------------

test('deleting a list takes it alone, and its number is never given out again', () => {
  const { core } = boot();
  const one = core.create(core.empty(), 'Lemons');
  const two = core.create(one.state, 'Limes');
  let s = core.remove(two.state, two.id);
  assert.deepStrictEqual(plain(s.lists.map((l) => l.name)), ['Lemons']);
  assert.strictEqual(core.create(s, 'Oranges').id, 'l3', 'a colour goes by this number (#1521)');
});

// --- shopping ticks -----------------------------------------------------------

test('shopping ticks are kept per list and for everything, apart', () => {
  const { core } = boot();
  const made = core.create(core.empty(), 'L');
  let s = core.setTicked(made.state, made.id, 'onion', true);
  s = core.setTicked(s, core.EVERYTHING, 'flour', true);
  assert.deepStrictEqual(plain(core.ticked(s, made.id)), ['onion']);
  assert.deepStrictEqual(plain(core.ticked(s, core.EVERYTHING)), ['flour']);
  s = core.setTicked(s, made.id, 'onion', false);
  assert.deepStrictEqual(plain(core.ticked(s, made.id)), []);
});

test('unticking named rows leaves the rest, and no names unticks them all', () => {
  const { core } = boot();
  const made = core.create(core.empty(), 'L');
  let s = made.state;
  ['onion', 'flour', 'egg'].forEach((key) => { s = core.setTicked(s, made.id, key, true); });
  s = core.setTicked(s, core.EVERYTHING, 'onion', true);
  s = core.untick(s, made.id, ['onion', 'egg']);
  assert.deepStrictEqual(plain(core.ticked(s, made.id)), ['flour'], 'only the named rows go');
  assert.deepStrictEqual(plain(core.ticked(s, core.EVERYTHING)), ['onion'], 'and only in that scope');
  s = core.untick(s, made.id);
  assert.deepStrictEqual(plain(core.ticked(s, made.id)), [], 'no names is every row');
});

test('a change to a recipe\'s portions or cook list, anywhere, unticks its lines everywhere once settled', () => {
  const { core } = boot();
  const one = core.create(core.empty(), 'L');
  const two = core.create(one.state, 'M');
  let s = core.setMember(two.state, one.id, A, true, 4);
  s = core.setMember(s, two.id, B, true, 2);
  s = core.setCooking(s, two.id, B, true);
  ['onion', 'flour'].forEach((key) => {
    s = core.setTicked(s, one.id, key, true);
    s = core.setTicked(s, core.EVERYTHING, key, true);
  });
  s = core.settle(s, () => []);
  s = core.setPortions(s, one.id, A, 4);
  assert.deepStrictEqual(plain(s.changed), [], 'the same portions, or a recipe not on the cook list, changes nothing');
  s = core.setCooking(s, one.id, A, true);
  assert.deepStrictEqual(plain(s.changed), [A]);
  s = core.setPortions(s, two.id, B, 3);
  assert.deepStrictEqual(plain(s.changed), [A, B]);
  const keysOf = (recipe) => ({ [A]: ['onion'], [B]: ['egg'] }[recipe]);
  s = core.settle(s, keysOf);
  assert.deepStrictEqual(plain(core.ticked(s, one.id)), ['flour'], 'its lines unticked on its list');
  assert.deepStrictEqual(plain(core.ticked(s, core.EVERYTHING)), ['flour'], 'and on everything');
  assert.deepStrictEqual(plain(s.changed), [], 'and the note cleared');
  s = core.setMember(s, two.id, B, false);
  assert.deepStrictEqual(plain(s.changed), [B], 'a cooking recipe taken off is a change');
});

// --- storage --------------------------------------------------------------------

test('food reads and writes one key, versioned, and nothing else', () => {
  const { lists, store } = boot();
  const made = lists.create('Lemons');
  lists.setMember(made.id, A, true, 4);
  assert.deepStrictEqual(store.keys(), [lists.KEY], 'only the new key is written');
  assert.match(lists.KEY, /^htf-lists-food-v\d+$/, 'the key names its site and version');
  const again = boot({ [lists.KEY]: store.read(lists.KEY) });
  assert.deepStrictEqual(plain(again.lists.all()), plain(lists.all()), 'a reload reads back what was written');
});

test("on load, food's old shortlist keys are removed by name; cocktails' are never touched", () => {
  const old = {
    'htf-shortlist-food-v1': '["/food/recipes/a/"]',
    'htf-shortlist-glasses-food-v1': '{}',
    'htf-shortlist-portions-food-v1': '{}',
    'htf-shortlist-portions-food-v2': '{}',
    'htf-shortlist-batches-food-v1': '{}',
    'htf-shortlist-ticked-food-v1': '[]',
    'htf-shortlists-food-v1': '{"lists":[]}',
    'htf-shortlist-cocktails-v1': '["/cocktails/x/"]',
    'htf-shortlist-glasses-cocktails-v1': '{"/cocktails/x/":2}',
    'isitrhubarbyet-season': 'keep me'
  };
  const { lists, store } = boot(old);
  lists.all();
  assert.deepStrictEqual(store.keys(), [
    'htf-shortlist-cocktails-v1', 'htf-shortlist-glasses-cocktails-v1', 'isitrhubarbyet-season'
  ], 'only food\'s old keys go; another site\'s data and cocktails\' live list stay');
});

test('a stored record in the wrong shape reads as no lists, and a bad list costs only itself', () => {
  for (const raw of ['not json', '[]', '{"lists": 3}', 'null']) {
    const { lists } = boot({ 'htf-lists-food-v1': raw });
    assert.deepStrictEqual(plain(lists.all()), [], `${raw} should read as no lists`);
  }
  const { lists } = boot({ 'htf-lists-food-v1': JSON.stringify({ lists: [
    { id: 'l1', name: 'Good', items: [{ recipe: A, portions: 4 }, { recipe: 7 }] },
    { id: 'l2', name: '' },
    'junk'
  ] }) });
  assert.deepStrictEqual(plain(lists.all()), [
    { id: 'l1', name: 'Good', items: [{ recipe: A, portions: 4, cooking: false }], ticked: [] }
  ]);
});

test('refresh() reads the key again, so a page back from the cache shows what another page saved', () => {
  const { lists, store } = boot();
  lists.all();
  const other = boot({ [lists.KEY]: store.read(lists.KEY) });
  other.lists.create('Made elsewhere');
  store.setItem(lists.KEY, other.store.read(other.lists.KEY));
  assert.strictEqual(lists.all().length, 0, 'without a refresh the page keeps what it read');
  lists.refresh();
  assert.deepStrictEqual(plain(lists.all().map((l) => l.name)), ['Made elsewhere']);
});

// --- bringing lists in ------------------------------------------------------------

test('a free name is the name, or the next "(n)" after it, cut to fit and never clashing', () => {
  const { lists } = boot();
  assert.strictEqual(lists.freeName('Lemons'), 'Lemons');
  lists.create('Lemons');
  assert.strictEqual(lists.freeName('lemons'), 'lemons (2)', 'a clash is a clash in any case');
  lists.create('Lemons (2)');
  assert.strictEqual(lists.freeName('Lemons'), 'Lemons (3)');
  const long = 'x'.repeat(lists.NAME_MAX);
  lists.create(long);
  const free = lists.freeName(long);
  assert.strictEqual(free.length, lists.NAME_MAX);
  assert.ok(free.endsWith(' (2)'), free);
  assert.strictEqual(lists.freeName('  '), 'Shared list', 'a link with no name');
});

test('bringing lists in adds new ones at the end, in order, under free names, in one write', () => {
  const { lists, store } = boot();
  lists.create('Lemons');
  let writes = 0;
  const set = store.setItem;
  store.setItem = (k, v) => { writes += 1; set(k, v); };
  const ids = lists.bringIn([
    { action: 'new', name: 'Lemons', items: [{ recipe: A, portions: 4 }, { recipe: B, portions: 1.5 }] },
    { action: 'new', name: 'Pies', items: [{ recipe: C, portions: 200 }] }
  ]);
  assert.strictEqual(writes, 1);
  assert.deepStrictEqual(plain(lists.all().map((l) => l.name)), ['Lemons', 'Lemons (2)', 'Pies']);
  assert.deepStrictEqual(plain(ids), [lists.all()[1].id, lists.all()[2].id]);
  assert.deepStrictEqual(plain(lists.all()[1].items),
    [{ recipe: A, portions: 4, cooking: false }, { recipe: B, portions: 1.5, cooking: false }]);
  assert.ok(lists.all()[2].items[0].portions <= 99, 'portions from a link are clamped like any other');
});

test('a merge adds only what the list lacks, its own portions winning; a skip does nothing', () => {
  const { lists } = boot();
  const lemons = lists.create('Lemons').id;
  lists.setMember(lemons, A, true, 8);
  const ids = lists.bringIn([
    { action: 'merge', into: lemons, items: [{ recipe: A, portions: 2 }, { recipe: B, portions: 3 }] },
    { action: 'skip', name: 'Pies', items: [{ recipe: C, portions: 1 }] }
  ]);
  assert.deepStrictEqual(plain(ids), [lemons]);
  assert.deepStrictEqual(plain(lists.all()), [{ id: lemons, name: 'Lemons', ticked: [],
    items: [{ recipe: A, portions: 8, cooking: false }, { recipe: B, portions: 3, cooking: false }] }]);
});

test('a merge brings a new recipe in as the link marks it; one already there keeps its own state', () => {
  const { lists } = boot();
  const lemons = lists.create('Lemons').id;
  lists.setMember(lemons, A, true, 8);
  lists.bringIn([{ action: 'merge', into: lemons, items: [
    { recipe: A, portions: 2, cooking: true }, { recipe: B, portions: 3, cooking: true }
  ] }]);
  assert.strictEqual(lists.cooking(lemons, A), false, 'my own state wins');
  assert.strictEqual(lists.cooking(lemons, B), true, 'a new recipe comes in as marked');
});

// --- cooking or still in the running -------------------------------------------------

function threeOnOne(core) {
  const made = core.create(core.empty(), 'L');
  let s = made.state;
  [A, B, C].forEach((r) => { s = core.setMember(s, made.id, r, true, 2); });
  return { id: made.id, s };
}

const order = (s) => plain(s.lists[0].items.map((i) => i.recipe + (i.cooking ? '*' : '')));

test('a recipe starts in the running, however it is added', () => {
  const { lists } = boot();
  const one = lists.create('One').id;
  lists.setMember(one, A, true, 4);
  lists.bringIn([{ action: 'new', name: 'Two', items: [{ recipe: B, portions: 1 }] }]);
  assert.strictEqual(lists.cooking(one, A), false);
  assert.strictEqual(lists.cooking(lists.all()[1].id, B), false);
});

test('cooking belongs to the recipe on that list, like portions', () => {
  const { core } = boot();
  let s = core.empty();
  const one = core.create(s, 'One'); s = one.state;
  const two = core.create(s, 'Two'); s = two.state;
  s = core.setMember(s, one.id, A, true, 4);
  s = core.setMember(s, two.id, A, true, 4);
  s = core.setCooking(s, one.id, A, true);
  assert.strictEqual(core.cooking(s, one.id, A), true);
  assert.strictEqual(core.cooking(s, two.id, A), false, 'the other list is untouched');
});

test('picking and putting back never move a recipe, and putting back keeps its portions', () => {
  const { core } = boot();
  let { id, s } = threeOnOne(core);
  s = core.setPortions(s, id, B, 7);
  s = core.setCooking(s, id, B, true);
  assert.deepStrictEqual(order(s), [A, B + '*', C]);
  s = core.setCooking(s, id, B, false);
  assert.deepStrictEqual(order(s), [A, B, C], 'undoing a mis-tap leaves everything as it was');
  assert.strictEqual(core.portions(s, id, B), 7);
});

test('cook all and put all back act on one list, or on every list', () => {
  const { core } = boot();
  let s = core.empty();
  const one = core.create(s, 'One'); s = one.state;
  const two = core.create(s, 'Two'); s = two.state;
  s = core.setMember(s, one.id, A, true, 1);
  s = core.setMember(s, two.id, B, true, 1);
  s = core.setAllCooking(s, one.id, true);
  assert.deepStrictEqual([core.cooking(s, one.id, A), core.cooking(s, two.id, B)], [true, false]);
  s = core.setAllCooking(s, core.EVERYTHING, true);
  assert.strictEqual(core.cooking(s, two.id, B), true);
  s = core.setAllCooking(s, core.EVERYTHING, false);
  assert.deepStrictEqual([core.cooking(s, one.id, A), core.cooking(s, two.id, B)], [false, false]);
});

test('a removed recipe goes back where it was, with its portions and its cook-list tick', () => {
  const { core } = boot();
  let { id, s } = threeOnOne(core);
  s = core.setPortions(s, id, B, 7);
  s = core.setCooking(s, id, B, true);
  const item = s.lists[0].items[1];
  s = core.setMember(s, id, B, false);
  assert.deepStrictEqual(order(s), [A, C]);
  s = core.insertBefore(s, id, item, C);
  assert.deepStrictEqual(order(s), [A, B + '*', C]);
  assert.strictEqual(core.portions(s, id, B), 7);
  s = core.insertBefore(s, id, item, A);
  assert.deepStrictEqual(order(s), [A, B + '*', C], 'one already there is left alone');
  s = core.setMember(s, id, C, false);
  s = core.insertBefore(s, id, { recipe: C, portions: 2 }, null);
  assert.deepStrictEqual(order(s), [A, B + '*', C], 'with nothing after it, at the end');
});

test('cooking survives a save and a reload, and an old record reads as all in the running', () => {
  const { lists, store } = boot();
  const id = lists.create('L').id;
  lists.setMember(id, A, true, 4);
  lists.setMember(id, B, true, 4);
  lists.setCooking(id, B, true);
  lists.setPortions(id, B, 6);
  lists.moveList(id, 0);
  lists.setTicked(id, 'onion', true);
  lists.rename(id, 'Renamed');
  const again = boot({ [lists.KEY]: store.read(lists.KEY) });
  assert.deepStrictEqual(plain(again.lists.get(id).items), [
    { recipe: A, portions: 4, cooking: false }, { recipe: B, portions: 6, cooking: true }
  ]);
  const old = boot({ 'htf-lists-food-v1': JSON.stringify({ next: 2, lists: [
    { id: 'l1', name: 'Old', items: [{ recipe: A, portions: 4 }], ticked: ['flour'] }
  ] }) });
  assert.strictEqual(old.lists.cooking('l1', A), false, 'a missing value is not cooking');
  assert.deepStrictEqual(plain(old.lists.ticked('l1')), ['flour'], 'the ticks survive too');
});

test('only a stored true is cooking', () => {
  for (const raw of ['true', 1, 'yes', null]) {
    const { lists } = boot({ 'htf-lists-food-v1': JSON.stringify({ lists: [
      { id: 'l1', name: 'L', items: [{ recipe: A, portions: 1, cooking: raw }] }
    ] }) });
    assert.strictEqual(lists.cooking('l1', A), false, `${JSON.stringify(raw)} is not cooking`);
  }
});

// --- a recipe that moved ---------------------------------------------------------------

const DRAFT = '/food/drafts/2-make/brioche/';
const MOVED = '/food/drafts/3-ready/brioche/';
const PUBLISHED = '/food/recipes/brioche/';

test('a list knows a recipe by its exact address, then by its slug', () => {
  const { core } = boot();
  const made = core.create(core.empty(), 'L');
  let s = core.setMember(made.state, made.id, DRAFT, true, 4);
  assert.deepStrictEqual(plain(core.listsWith(s, PUBLISHED)), [made.id], 'published, it is still on the list');
  s = core.setMember(s, made.id, PUBLISHED, true, 2);
  assert.strictEqual(s.lists[0].items.length, 1, 'and ticking it again does not add it twice');
  s = core.setCooking(s, made.id, MOVED, true);
  assert.strictEqual(core.cooking(s, made.id, DRAFT), true);
  s = core.setMember(s, made.id, PUBLISHED, false);
  assert.strictEqual(s.lists[0].items.length, 0, 'and it comes off by either address');
});

test('resolving an address tries it exactly, then the slug, preferring a published recipe', () => {
  const { core } = boot();
  const known = [MOVED, PUBLISHED, A];
  assert.strictEqual(core.resolve(MOVED, known), MOVED, 'an exact match wins, draft or not');
  assert.strictEqual(core.resolve(DRAFT, known), PUBLISHED, 'a slug match prefers the published one');
  assert.strictEqual(core.resolve(DRAFT, [MOVED, A]), MOVED);
  assert.strictEqual(core.resolve(DRAFT, [A]), null, 'not on this build');
});

test('a recipe this build cannot find stays stored, untouched, through any write', () => {
  const { lists, store } = boot({ 'htf-lists-food-v1': JSON.stringify({ next: 2, lists: [
    { id: 'l1', name: 'L', items: [{ recipe: DRAFT, portions: 3, cooking: true }] }
  ] }) });
  lists.setMember('l1', A, true, 1);
  lists.setAllCooking('l1', true);
  const saved = JSON.parse(store.read(lists.KEY)).lists[0].items[0];
  assert.deepStrictEqual(saved, { recipe: DRAFT, portions: 3, cooking: true });
});

test('one recipe held twice is kept once, in the first place, published, cooking if either was', () => {
  const { lists } = boot({ 'htf-lists-food-v1': JSON.stringify({ lists: [
    { id: 'l1', name: 'L', items: [
      { recipe: DRAFT, portions: 3, cooking: false },
      { recipe: A, portions: 1 },
      { recipe: PUBLISHED, portions: 5, cooking: true }
    ] }
  ] }) });
  assert.deepStrictEqual(plain(lists.get('l1').items), [
    { recipe: PUBLISHED, portions: 3, cooking: true }, { recipe: A, portions: 1, cooking: false }
  ]);
});

test('a write that throws still leaves the lists working for this visit', () => {
  const store = storage();
  store.setItem = () => { throw new Error('QuotaExceededError'); };
  const page = makePage({ 'base-url': '/', 'site-key': 'food' });
  page.localStorage = store;
  load(['assets/js/assets.js', 'assets/js/shortlists-store.js'], page);
  const made = page.HTF.lists.create('Lemons');
  assert.strictEqual(page.HTF.lists.all().length, 1, 'the list exists in memory');
  assert.strictEqual(made.error, undefined);
});

// --- a recipe that moved from serves: to makes: ----------------------------------

const TURKEY = '/food/recipes/christmas-turkey/';
const saved = (portions, more) => ({ 'htf-lists-food-v1': JSON.stringify({ next: 2, lists: [
  { id: 'l1', name: 'Christmas', items: [Object.assign({ recipe: TURKEY, portions }, more)], ticked: ['butter'] }] }) });

function bootMoved(initial) {
  const store = storage(initial);
  const page = makePage({ 'base-url': '/', 'site-key': 'food', 'old-portions': '{"christmas-turkey":8}' });
  page.localStorage = store;
  load(['assets/js/assets.js', 'assets/js/shortlists-store.js'], page);
  return { lists: page.HTF.lists, store };
}

test('a turkey saved in portions reads as turkeys: 8 and 10 are one, 16 is two', () => {
  for (const [portions, turkeys] of [[8, 1], [10, 1], [16, 2], [12, 2], [2, 1], [99, 12]]) {
    assert.strictEqual(bootMoved(saved(portions)).lists.portions('l1', TURKEY), turkeys,
      `${portions} portions of a recipe that served 8`);
  }
});

test('a converted number is never divided again, through saves and reloads', () => {
  const first = bootMoved(saved(16));
  first.lists.setTicked('l1', 'salt', true);
  const again = bootMoved({ 'htf-lists-food-v1': first.store.read('htf-lists-food-v1') });
  assert.strictEqual(again.lists.portions('l1', TURKEY), 2, 'two turkeys stay two');
  again.lists.setPortions('l1', TURKEY, 9);
  const third = bootMoved({ 'htf-lists-food-v1': again.store.read('htf-lists-food-v1') });
  assert.strictEqual(third.lists.portions('l1', TURKEY), 9, 'nine turkeys asked for are nine');
});

test('a turkey added after the move counts turkeys, through a remove and its undo', () => {
  const { lists, store } = bootMoved({});
  const id = lists.create('Eve').id;
  lists.setMember(id, TURKEY, true, 1);
  lists.setPortions(id, TURKEY, 2);
  const item = lists.get(id).items[0];
  lists.setMember(id, TURKEY, false);
  lists.insertBefore(id, item, null);
  const again = bootMoved({ 'htf-lists-food-v1': store.read('htf-lists-food-v1') });
  assert.strictEqual(again.lists.portions(id, TURKEY), 2);
});

test('a number that had to round unticks its shopping lines; an exact one leaves them', () => {
  for (const [portions, left] of [[10, []], [16, ['butter']]]) {
    const { lists } = bootMoved(saved(portions, { cooking: true }));
    lists.settle(() => ['butter']);
    assert.deepStrictEqual(plain(lists.ticked('l1')), left, `${portions} portions`);
  }
});

test('a recipe that has not moved keeps its number and gains no mark', () => {
  const { lists } = boot(saved(8));
  assert.deepStrictEqual(plain(lists.get('l1').items), [{ recipe: TURKEY, portions: 8, cooking: false }]);
});
