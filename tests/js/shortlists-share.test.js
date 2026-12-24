// HTF.listsShare (assets/js/shortlists-share.js): lists as links and links
// as lists, with no DOM. MANUAL §8.9.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const share = require('../../assets/js/shortlists-share.js');

const BASE = 'https://example.org/helen-triages/food/shortlists/';
const STARTERS = { name: 'Christmas starters & nibbles', items: [
  { recipe: '/helen-triages/food/recipes/canapes/gougeres/', portions: 12 },
  { recipe: '/helen-triages/food/recipes/cookies/', portions: 1.5 }
] };

test('a list\'s link carries its recipes by slug, their portions in order, and its name', () => {
  assert.strictEqual(share.link(BASE, STARTERS),
    BASE + '?shortlist=gougeres,cookies&portions=12,1.5&list=Christmas%20starters%20%26%20nibbles');
});

test('a block is one "Name: link" line per list, in order, and reads back as it was', () => {
  const lemons = { name: 'Lemons', items: [] };
  const text = share.block(BASE, [STARTERS, lemons]);
  assert.strictEqual(text.split('\n').length, 2);
  assert.ok(text.startsWith('Christmas starters & nibbles: ' + BASE + '?shortlist='));
  assert.deepStrictEqual(share.readBlock(text), [
    { name: 'Christmas starters & nibbles', items: [{ slug: 'gougeres', portions: 12, cooking: false }, { slug: 'cookies', portions: 1.5, cooking: false }] },
    { name: 'Lemons', items: [] }
  ]);
});

test('an older link with no portions reads each as null, for the recipe\'s own default', () => {
  const old = 'Christmas sides: http://localhost:5000/helen-triages/food/?shortlist=roast-potatoes,sprouts&list=Christmas%20sides';
  assert.deepStrictEqual(share.readBlock(old), [{ name: 'Christmas sides',
    items: [{ slug: 'roast-potatoes', portions: null, cooking: false }, { slug: 'sprouts', portions: null, cooking: false }] }]);
});

test('an unnamed link is named by its line, or not at all', () => {
  assert.deepStrictEqual(share.readBlock('Pies: https://x.org/food/?shortlist=a,b'),
    [{ name: 'Pies', items: [{ slug: 'a', portions: null, cooking: false }, { slug: 'b', portions: null, cooking: false }] }]);
  assert.strictEqual(share.readBlock('https://x.org/food/?shortlist=a')[0].name, '');
  assert.strictEqual(share.read('?shortlist=a').name, '');
});

test('reading is lenient: odd slugs and repeats dropped, bad portions defaulted, chatter passed over', () => {
  const text = [
    'Here you go!',
    '',
    'Mine: https://x.org/food/shortlists/?shortlist=a,A,../etc,b&portions=2,9,x,-1&list=Mine',
    'and that is all'
  ].join('\n');
  assert.deepStrictEqual(share.readBlock(text),
    [{ name: 'Mine', items: [{ slug: 'a', portions: 2, cooking: false }, { slug: 'b', portions: null, cooking: false }] }]);
  assert.deepStrictEqual(share.readBlock('nothing here'), []);
  assert.strictEqual(share.read('?list=Lemons'), null, 'no shortlist, no list');
});

test('a link marks which recipes are on the cook list, and only when any is', () => {
  const picked = { name: 'Eve', items: [
    { recipe: '/food/recipes/a/', portions: 2, cooking: false },
    { recipe: '/food/recipes/b/', portions: 4, cooking: true }
  ] };
  const url = share.link(BASE, picked);
  assert.strictEqual(url, BASE + '?shortlist=a,b&portions=2,4&cook=0,1&list=Eve');
  assert.deepStrictEqual(share.read(url).items,
    [{ slug: 'a', portions: 2, cooking: false }, { slug: 'b', portions: 4, cooking: true }]);
  assert.ok(!share.link(BASE, STARTERS).includes('cook='), 'nothing on the cook list, no `cook`');
});

test('an older link with no `cook` reads every recipe as in the running', () => {
  const old = 'Sides: https://x.org/food/shortlists/?shortlist=a,b&portions=2,3&list=Sides';
  assert.deepStrictEqual(share.readBlock(old)[0].items.map((item) => item.cooking), [false, false]);
  assert.deepStrictEqual(share.read('?shortlist=a,b,c&cook=1,x').items.map((item) => item.cooking),
    [true, false, false], 'only a 1 is cooking; a short or odd list leaves the rest in the running');
});

test('the shopping list\'s link is every cook-list row, a recipe on two lists added up', () => {
  const list = share.cookList([
    { recipe: '/food/a/', portions: 4 }, { recipe: '/food/b/', portions: 1.5 }, { recipe: '/food/a/', portions: 2 }
  ], 'cook lists');
  assert.strictEqual(list.name, 'cook lists');
  assert.deepStrictEqual(list.items.map((item) => [item.recipe, item.portions, item.cooking]),
    [['/food/a/', 6, true], ['/food/b/', 1.5, true]]);
  assert.strictEqual(share.link('https://x/s/', list), 'https://x/s/?shortlist=a,b&portions=6,1.5&cook=1,1&list=cook%20lists');
});

test('a backup written with the older `cooking` still brings its cook list in', () => {
  assert.deepStrictEqual(share.read('?shortlist=a,b&cooking=0,1').items.map((item) => item.cooking), [false, true]);
});

test('a slug is the last part of a recipe\'s address, whatever folder it sits in', () => {
  assert.strictEqual(share.slugOf('/helen-triages/food/recipes/a/b/gougeres/'), 'gougeres');
  assert.strictEqual(share.slugOf('/food/recipes/gougeres/?list=l1'), 'gougeres');
});

test('a link marks a number that counts what is made; an older link has no mark', () => {
  const list = share.cookList([
    { recipe: '/food/recipes/turkey/', portions: 2, made: true }, { recipe: '/food/recipes/b/', portions: 4 }
  ], 'Eve');
  const url = share.link(BASE, list);
  assert.strictEqual(url, BASE + '?shortlist=turkey,b&portions=2,4&cook=1,1&made=1,0&list=Eve');
  assert.deepStrictEqual(share.read(url).items, [
    { slug: 'turkey', portions: 2, cooking: true, made: true }, { slug: 'b', portions: 4, cooking: true }]);
  assert.ok(!('made' in share.read('?shortlist=turkey&portions=8').items[0]),
    'unmarked, so the page converts its portions');
});
