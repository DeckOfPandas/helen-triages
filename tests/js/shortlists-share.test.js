// HTF.listsShare (assets/js/shortlists-share.js): the menu as a link, and
// the older shortlist links read back. MANUAL §8.9.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const S = require('../../assets/js/shortlists-share.js');

const COURSES = [
  { name: 'christmas eve starters', slugs: ['griddle-cakes', 'soup'] },
  { name: 'mains & sides: the big one', slugs: ['wellington'] }
];

test('a menu link carries the name, the dishes in order with their group breaks, the list names and whether they show', () => {
  const link = S.menuLink('https://example.test/food/menu/', { name: 'christmas eve', show_list_names: true }, COURSES);
  assert.ok(link.startsWith('https://example.test/food/menu/?'), `the link should open the menu page, got ${link}`);
  assert.deepStrictEqual(S.readMenu(link), { name: 'christmas eve', show_list_names: true, courses: COURSES },
    'reading the link back should give exactly what went in, in order');
});

test('a menu link says when list names are hidden, and still carries them', () => {
  const link = S.menuLink('/food/menu/', { name: '', show_list_names: false }, COURSES);
  const read = S.readMenu(link);
  assert.strictEqual(read.show_list_names, false, 'the link should say the names are hidden');
  assert.strictEqual(read.name, '', 'a menu with no name carries none');
  assert.deepStrictEqual(read.courses.map((c) => c.name), COURSES.map((c) => c.name),
    'the names should travel all the same, so the breaks between groups survive');
});

test('a list name survives every character a link would mangle', () => {
  const odd = [{ name: 'fish & chips: 50% off? yes+no/maybe #1 “quoted”', slugs: ['a'] }];
  const read = S.readMenu(S.menuLink('/food/menu/', { name: 'tea & cake', show_list_names: true }, odd));
  assert.strictEqual(read.courses[0].name, odd[0].name);
  assert.strictEqual(read.name, 'tea & cake');
});

test('a link with no dishes, or none of the menu\'s keys, is not a menu', () => {
  assert.strictEqual(S.readMenu('/food/menu/'), null);
  assert.strictEqual(S.readMenu('/food/menu/?shortlist=a,b'), null);
  assert.strictEqual(S.readMenu('/food/menu/?menu=empty&names=1'), null, 'a menu with no course has nothing to show');
});

test('a hand-edited menu link keeps only usable slugs and drops an empty course', () => {
  const read = S.readMenu('/food/menu/?menu=x&course=mains:ok-slug,Not%20A%20Slug,,ok-slug&course=empty:&course=:lonely');
  assert.deepStrictEqual(read.courses, [{ name: 'mains', slugs: ['ok-slug'] }, { name: '', slugs: ['lonely'] }],
    'a bad or repeated slug should be passed over, and a course left with none dropped');
});

test('a link from the single shortlist reads as its slugs, in order', () => {
  assert.deepStrictEqual(S.read('?shortlist=dal,scones'),
    { name: '', ticks: false, items: [{ slug: 'dal', portions: null, cooking: false }, { slug: 'scones', portions: null, cooking: false }] });
});

test('a list goes as one link and reads back with its name, its ticks and its counts', () => {
  const sent = { name: 'Boxing  day & after', on_menu: true, recipes: [
    { slug: 'dal', title: 'Dal', cook: false },
    { slug: 'turkey', title: 'Turkey', cook: true, portions: 2 },
    { slug: 'sprouts', title: 'Sprouts', cook: true, crossed_out: true }
  ] };
  const link = S.listLink('https://x.test/food/shortlists/', sent);
  assert.strictEqual(link,
    'https://x.test/food/shortlists/?shortlist=dal,turkey&list=Boxing%20day%20%26%20after&cook=0,1&portions=,2&made=0,1',
    'a crossed-out recipe should stay behind');
  assert.deepStrictEqual(S.read(link), { name: 'Boxing day & after', ticks: true, items: [
    { slug: 'dal', portions: null, cooking: false },
    { slug: 'turkey', portions: 2, cooking: true, made: true }
  ] });
  const plain = S.listLink('/food/shortlists/', { name: 'ideas', recipes: [{ slug: 'dal' }, { slug: 'scones' }] });
  assert.strictEqual(plain, '/food/shortlists/?shortlist=dal,scones&list=ideas&cook=0,0', 'no count, so no portions or made');
  assert.strictEqual(S.read(plain).ticks, true, 'a list with nothing ticked still says so');
});

test('a link from a list reads with its portions, cook list, made marks and name', () => {
  const read = S.read('https://x.test/food/shortlists/?shortlist=dal,turkey&portions=6,2&cook=0,1&made=0,1&list=Boxing%20day');
  assert.deepStrictEqual(read, { name: 'Boxing day', ticks: true, items: [
    { slug: 'dal', portions: 6, cooking: false },
    { slug: 'turkey', portions: 2, cooking: true, made: true }
  ] });
  assert.strictEqual(S.read('?shortlist=dal&cooking=1').items[0].cooking, true, 'the older &cooking= should still be read');
});

test('"?shortlist=1" names no recipes, and a page with no shortlist key reads as no link', () => {
  assert.deepStrictEqual(S.read('?shortlist=1').items, [],
    '"1" means this browser\'s own lists, never a recipe called 1');
  assert.strictEqual(S.read('?list=x'), null);
});
