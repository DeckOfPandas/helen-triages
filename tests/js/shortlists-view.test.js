// HTF.listsView (assets/js/shortlists-view.js): what the shortlists page and
// the picker say and show for the lists they are given. MANUAL §8.9.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const V = require('../../assets/js/shortlists-view.js');

// The site has every recipe but the ones named "draft-…".
const known = (slug) => !/^draft-/.test(slug);

const r = (slug, flags) => Object.assign({ slug, title: slug }, flags || {});
const list = (name, recipes, onMenu) => ({ name, on_menu: onMenu !== false, recipes });

const STARTERS = list('starters', [r('soup'), r('draft-terrine', { cook: true }), r('cakes', { cook: true })]);
const MAINS = list('mains', [r('wellington', { cook: true }), r('duck'), r('goose', { cook: true, crossed_out: true })]);
const IDEAS = list('ideas', [r('ham', { cook: true }), r('turkey')], false);
const EMPTY = list('puddings', []);

test('a recipe counts on a list while it is not crossed out and the site has it', () => {
  assert.deepStrictEqual(V.live(MAINS, known).map((x) => x.slug), ['wellington', 'duck'],
    'a crossed-out recipe should not count');
  assert.deepStrictEqual(V.live(STARTERS, known).map((x) => x.slug), ['soup', 'cakes'],
    'nor one the site does not have');
});

test('what is cooked is ticked, not crossed out, and on this site', () => {
  assert.deepStrictEqual(V.cooked(MAINS, known).map((x) => x.slug), ['wellington'],
    'a crossed-out recipe keeps its tick but is not cooked');
  assert.deepStrictEqual(V.cooked(STARTERS, known).map((x) => x.slug), ['cakes'],
    'a recipe the site lacks is left off the menu and the shopping list');
});

test('a list counts as its recipes all it holds that is not crossed out, on this site or not', () => {
  assert.deepStrictEqual(V.kept(MAINS).map((x) => x.slug), ['wellington', 'duck']);
  assert.deepStrictEqual(V.kept(STARTERS).map((x) => x.slug), ['soup', 'draft-terrine', 'cakes']);
});

test('the line under a list on the left counts recipes, and how many are staged', () => {
  assert.strictEqual(V.railText(MAINS, known), '2 recipes, 1 staged');
  assert.strictEqual(V.railText(STARTERS, known), '3 recipes, 1 staged', 'a recipe the site lacks is still on the list');
  assert.strictEqual(V.railText(list('x', [r('a'), r('b'), r('c')]), known), '3 recipes');
  assert.strictEqual(V.railText(list('x', [r('a')]), known), '1 recipe');
  assert.strictEqual(V.railText(EMPTY, known), '0 recipes');
});

test('the line under the open list counts its recipes, what is staged, and in brackets what the site lacks', () => {
  assert.strictEqual(V.countText(STARTERS, known), '3 recipes, 1 staged for cooking (1 not on this site)');
  assert.strictEqual(V.countText(MAINS, known), '2 recipes, 1 staged for cooking');
  assert.strictEqual(V.countText(IDEAS, known), '2 recipes, 1 staged for cooking · this list is not on the menu');
  assert.strictEqual(V.countText(list('x', [r('draft-a', { crossed_out: true }), r('b')]), known), '1 recipe, 0 staged for cooking',
    'a crossed-out recipe should count nowhere, on this site or not');
});

test('a row off the menu says why, and an empty list says so by name', () => {
  assert.strictEqual(V.offText(r('draft-a'), false), 'not on this site');
  assert.strictEqual(V.offText(r('a', { crossed_out: true }), true), 'crossed out');
  assert.strictEqual(V.offText(r('draft-a', { crossed_out: true }), false), 'crossed out · not on this site');
  assert.strictEqual(V.emptyText(EMPTY), 'Nothing on puddings yet.');
});

test('the menu is what is ticked to cook on the lists ticked "menu", grouped by list in list order', () => {
  const courses = V.courses([STARTERS, IDEAS, EMPTY, MAINS], known);
  assert.deepStrictEqual(courses.map((c) => [c.name, c.recipes.map((x) => x.slug)]),
    [['starters', ['cakes']], ['mains', ['wellington']]],
    'a list off the menu, a list with nothing ticked, a crossed-out dish and a recipe the site lacks should all be left out');
});

test('an empty menu says why', () => {
  assert.strictEqual(V.menuEmptyText([IDEAS], known), 'No list is on the menu. Tick “menu” beside a list.');
  assert.strictEqual(V.menuEmptyText([EMPTY, list('x', [r('a')])], known), 'Nothing staged for cooking yet.');
  assert.strictEqual(V.menuEmptyText([MAINS], known), '', 'a menu with a dish on it needs no note');
});

test('a shortlist button reads "shortlist", the one list\'s name, or how many lists', () => {
  assert.deepStrictEqual(V.buttonWords([]), { word: 'shortlist', on: false, name: false });
  assert.deepStrictEqual(V.buttonWords(['christmas canapes']), { word: 'christmas canapes', on: true, name: true },
    'on one list the button should name it, as written');
  assert.deepStrictEqual(V.buttonWords(['a', 'b']), { word: '2 lists', on: true, name: false });
});

test('the header link and the link beside the pill count lists', () => {
  assert.strictEqual(V.headerText(3), '3', 'the header shows the count; its tick is drawn by the stylesheet, not written as a glyph');
  assert.strictEqual(V.headerLabel(3), 'shortlists (3)', 'and is named in full for a screen reader');
  assert.strictEqual(V.seeText(1), 'see shortlists (1)');
});

test('an unticked recipe says how many things it adds to the menu\'s shopping list', () => {
  assert.strictEqual(V.newThings(['butter', 'eggs', 'flour'], ['butter', 'milk']), 2);
  assert.strictEqual(V.newThings(['butter', 'butter', 'eggs'], []), 2, 'a thing a recipe uses twice is one new thing');
  assert.strictEqual(V.addsText(5), 'adds 5 new things');
  assert.strictEqual(V.addsText(1), 'adds 1 new thing');
  assert.strictEqual(V.addsText(0), 'adds nothing new');
});

test('deleting a list asks in the page, with the count it removes', () => {
  assert.strictEqual(V.deleteQuestion(MAINS), 'Delete “mains” and take its 3 recipes off it?');
  assert.strictEqual(V.deleteQuestion(list('x', [r('a')])), 'Delete “x” and take its 1 recipe off it?');
});

test('replacing asks first, with the count it removes', () => {
  assert.strictEqual(V.replaceQuestion(9), 'Replace the 9 lists here with what is in the box?');
  assert.strictEqual(V.replaceQuestion(1), 'Replace the 1 list here with what is in the box?');
});

test('a bring-in says what came in and what the site lacks, never dropping it silently', () => {
  assert.strictEqual(V.broughtText(9, false, 0), 'Added 9 lists.');
  assert.strictEqual(V.broughtText(1, true, 0), 'Replaced with 1 list.');
  assert.strictEqual(V.broughtText(2, false, 3), 'Added 2 lists. 3 recipes not on this site: kept and greyed.');
  assert.strictEqual(V.broughtText(2, true, 1), 'Replaced with 2 lists. 1 recipe not on this site: kept and greyed.');
});

test('the move bar says what to do, then how many are going', () => {
  assert.strictEqual(V.moveText(0), 'Tick the recipes to move, then pick where they go.');
  assert.strictEqual(V.moveText(1), 'Move 1 recipe to:');
  assert.strictEqual(V.moveText(4), 'Move 4 recipes to:');
});

test('the shopping view counts what it shops for', () => {
  assert.strictEqual(V.shopCountText(5, 3), '5 recipes staged for cooking, from 3 lists on the menu');
  assert.strictEqual(V.shopCountText(1, 1), '1 recipe staged for cooking, from 1 list on the menu');
});

test('a recipe the site lacks is named by its stored title, or failing that its slug in words', () => {
  assert.strictEqual(V.nameOf({ slug: 'a-draft-recipe', title: 'A Draft Recipe from the Laptop' }), 'A Draft Recipe from the Laptop');
  assert.strictEqual(V.nameOf({ slug: 'a-draft-recipe', title: '' }), 'a draft recipe');
});

test('no string builds a possessive from a list name or uses the second person', () => {
  const said = [
    V.railText(MAINS, known), V.countText(IDEAS, known), V.menuEmptyText([IDEAS], known),
    V.menuEmptyText([EMPTY], known), V.deleteQuestion(MAINS), V.replaceQuestion(2),
    V.broughtText(2, false, 1), V.moveText(0), V.moveText(2), V.shopCountText(2, 2),
    V.addsText(2), V.nameProblemText('clash', 'mains'), V.nameProblemText('empty', ''),
    V.movedText('mains', 0, 3), V.crossedText(2)
  ].join('\n');
  assert.doesNotMatch(said, /\byou(r|rs)?\b/i, 'nothing this feature says should use the second person');
  assert.doesNotMatch(said, /mains[’']s\b/, 'and no possessive should be built from a list name');
});
