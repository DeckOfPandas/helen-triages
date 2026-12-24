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
    { name: '', items: [{ slug: 'dal', portions: null, cooking: false }, { slug: 'scones', portions: null, cooking: false }] });
});

test('a link from the named lists that were taken out reads with its portions, cook list, made marks and name', () => {
  const read = S.read('https://x.test/food/shortlists/?shortlist=dal,turkey&portions=6,2&cook=0,1&made=0,1&list=Boxing%20day');
  assert.deepStrictEqual(read, { name: 'Boxing day', items: [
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
