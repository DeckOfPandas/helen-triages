// shortlists-view.js: what the shortlists page and the picker say and show
// for the lists they are given, as HTF.listsView. No DOM and no storage:
// loaded as a <script>, and by require() in the tests. MANUAL §8.9.
// `known(slug)` is the page's: whether this site has the recipe. One it
// lacks is kept and shown greyed, and counts nowhere.

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.HTF = root.HTF || {};
    root.HTF.listsView = factory();
  }
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  function plural(n, word) {
    return n + ' ' + word + (n === 1 ? '' : 's');
  }

  // Still in the running: not crossed out, and on this site.
  function live(list, known) {
    return list.recipes.filter(function (r) { return r.crossed_out !== true && known(r.slug); });
  }

  // What the menu and the shopping list take from a list.
  function cooked(list, known) {
    return live(list, known).filter(function (r) { return r.cook === true; });
  }

  function missing(list, known) {
    return list.recipes.filter(function (r) { return !known(r.slug); });
  }

  function crossed(list) {
    return list.recipes.filter(function (r) { return r.crossed_out === true; });
  }

  // What a list counts as its recipes: all it holds that is not crossed out,
  // on this site or not.
  function kept(list) {
    return list.recipes.filter(function (r) { return r.crossed_out !== true; });
  }

  function railText(list, known) {
    var staged = cooked(list, known).length;
    return plural(kept(list).length, 'recipe') + (staged ? ', ' + staged + ' staged' : '');
  }

  function countText(list, known) {
    var lacking = missing({ recipes: kept(list) }, known).length;
    return plural(kept(list).length, 'recipe') + ', ' + cooked(list, known).length + ' staged for cooking' +
      (lacking ? ' (' + lacking + ' not on this site)' : '') +
      (list.on_menu === false ? ' · this list is not on the menu' : '');
  }

  // Why a row is off the menu, under its name.
  function offText(recipe, here) {
    if (recipe.crossed_out === true) return here ? 'crossed out' : 'crossed out · not on this site';
    return 'not on this site';
  }

  function emptyText(list) {
    return 'Nothing on ' + list.name + ' yet.';
  }

  // The menu's groups: each list ticked "menu" that has something ticked
  // to cook, in the lists' order, its dishes in the list's order.
  function courses(lists, known) {
    return lists.filter(function (list) { return list.on_menu !== false; })
      .map(function (list) { return { name: list.name, recipes: cooked(list, known) }; })
      .filter(function (course) { return course.recipes.length; });
  }

  function menuEmptyText(lists, known) {
    if (!lists.some(function (list) { return list.on_menu !== false; })) {
      return 'No list is on the menu. Tick “menu” beside a list.';
    }
    return courses(lists, known).length ? '' : 'Nothing staged for cooking yet.';
  }

  // A recipe button's word, for the lists it is on. The mark before it is
  // the stylesheet's; `name` says the word is a list's name, shown as written.
  function buttonWords(names) {
    if (!names.length) return { word: 'shortlist', on: false, name: false };
    if (names.length === 1) return { word: names[0], on: true, name: true };
    return { word: names.length + ' lists', on: true, name: false };
  }

  // The header's link shows how many lists there are, after a tick its
  // stylesheet draws; its name is said in full.
  function headerText(n) { return String(n); }
  function headerLabel(n) { return 'shortlists (' + n + ')'; }
  function seeText(n) { return 'see shortlists (' + n + ')'; }

  // How many of a recipe's shopping lines the menu's list does not have yet.
  function newThings(keys, have) {
    var fresh = [];
    keys.forEach(function (key) {
      if (have.indexOf(key) === -1 && fresh.indexOf(key) === -1) fresh.push(key);
    });
    return fresh.length;
  }

  function addsText(n) {
    return n ? 'adds ' + n + ' new thing' + (n === 1 ? '' : 's') : 'adds nothing new';
  }

  function deleteQuestion(list) {
    return 'Delete “' + list.name + '” and take its ' + plural(list.recipes.length, 'recipe') + ' off it?';
  }

  function replaceQuestion(n) {
    return 'Replace the ' + plural(n, 'list') + ' here with what is in the box?';
  }

  // `lacking`: recipes brought in that this site does not have.
  function broughtText(n, replaced, lacking) {
    return (replaced ? 'Replaced with ' : 'Added ') + plural(n, 'list') + '.' +
      (lacking ? ' ' + plural(lacking, 'recipe') + ' not on this site: kept and greyed.' : '');
  }

  function moveText(n) {
    return n ? 'Move ' + plural(n, 'recipe') + ' to:' : 'Tick the recipes to move, then pick where they go.';
  }

  function shopCountText(recipes, lists) {
    return plural(recipes, 'recipe') + ' staged for cooking, from ' + plural(lists, 'list') + ' on the menu';
  }

  function crossedText(n) { return 'remove ' + n + ' crossed out'; }

  // A recipe this site lacks: the title it was stored with, else its slug.
  function nameOf(recipe) {
    return recipe.title || String(recipe.slug).replace(/-/g, ' ');
  }

  // The line under a refused name: `problem` is the store's 'empty' or 'clash'.
  function nameProblemText(problem, name) {
    if (problem === 'empty') return 'A list needs a name.';
    return 'There is already a list called “' + name + '”.';
  }

  // What the live region says after a keyboard move; `to` counts from 0.
  function movedText(name, to, total) {
    return name + ' moved to ' + (to + 1) + ' of ' + total + '.';
  }

  return {
    plural: plural, live: live, cooked: cooked, missing: missing, crossed: crossed, kept: kept,
    railText: railText, countText: countText, offText: offText, emptyText: emptyText,
    courses: courses, menuEmptyText: menuEmptyText,
    buttonWords: buttonWords, headerText: headerText, headerLabel: headerLabel, seeText: seeText,
    newThings: newThings, addsText: addsText,
    deleteQuestion: deleteQuestion, replaceQuestion: replaceQuestion, broughtText: broughtText,
    moveText: moveText, shopCountText: shopCountText, crossedText: crossedText,
    nameOf: nameOf, nameProblemText: nameProblemText, movedText: movedText
  };
});
