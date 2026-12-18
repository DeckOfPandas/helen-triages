// shortlists-view.js: what the shortlists page shows for the lists it is
// given (#1521), as HTF.listsView. No DOM and no storage: loaded as a
// <script>, and by require() in the tests. Site-agnostic. MANUAL §8.9.

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.HTF = root.HTF || {};
    root.HTF.listsView = factory();
  }
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var EVERYTHING = 'everything';

  function find(lists, id) {
    for (var i = 0; i < lists.length; i += 1) {
      if (lists[i].id === id) return lists[i];
    }
    return null;
  }

  // One row per recipe per list: a recipe cooked on two lists is cooked twice.
  function rows(lists, scope) {
    var chosen = scope === EVERYTHING ? lists : [find(lists, scope)].filter(Boolean);
    var out = [];
    chosen.forEach(function (list) {
      list.items.forEach(function (item) {
        out.push({ list: list.id, recipe: item.recipe, portions: item.portions, cooking: item.cooking === true });
      });
    });
    return out;
  }

  // The rows the shopping list is made from.
  function cookingRows(lists, scope) {
    return rows(lists, scope).filter(function (row) { return row.cooking; });
  }

  // "3 of 15": on the cook list, of the list's recipes.
  function ofText(list) {
    var picked = list.items.filter(function (item) { return item.cooking; }).length;
    return picked + ' of ' + list.items.length;
  }

  // The overview's way to the shopping list: "shopping list for cook lists (5 recipes)".
  function shoppingLinkText(n) {
    return 'shopping list for cook lists (' + countText(n) + ')';
  }

  // What the overview's reset asks: n is every cook list's recipes.
  function resetQuestion(n) {
    return (n === 1 ? 'Put 1 recipe' : 'Put all ' + n + ' recipes') + ' back in the running?';
  }

  function countText(n) {
    return n + (n === 1 ? ' recipe' : ' recipes');
  }

  // Under a heading: "80 recipes on 9 lists · from £777.29" on the overview,
  // "10 recipes · from £86.53" on a list; `cost` is a money text or ''.
  function overviewText(lists, cost) {
    return countText(rows(lists, EVERYTHING).length) + ' on ' + lists.length +
      (lists.length === 1 ? ' list' : ' lists') + (cost ? ' · ' + cost : '');
  }

  function listText(list, cost) {
    return countText(list.items.length) + (cost ? ' · ' + cost : '');
  }

  // The lists either side of `id`, in the reader's order, or null at an end:
  // the foot of a list's page never wraps round.
  function neighbours(lists, id) {
    var at = -1;
    lists.forEach(function (list, i) { if (list.id === id) at = i; });
    return {
      previous: at > 0 ? lists[at - 1] : null,
      next: at !== -1 && at < lists.length - 1 ? lists[at + 1] : null
    };
  }

  /* The shopping entries for some rows, through a site's shopping-rows
     instance (`has`, `count`, `scale`, `entries`). */
  function shoppingEntries(someRows, shop) {
    var out = [];
    someRows.forEach(function (row) {
      if (!shop.has(row.recipe)) return;
      var n = shop.count(row.recipe, row.portions);
      out = out.concat(shop.entries(row.recipe, shop.scale(row.recipe, n)));
    });
    return out;
  }

  /* A recipe button's word: how many lists it is on, or, filling one list
     (`into`: { name, on }), that list's name. `onlyName`, the name of the
     one list it is on, is the word instead of "1 list" (the recipe page's
     pill). The mark is the stylesheet's. */
  function buttonWords(count, into, onlyName) {
    if (into) return { word: into.name, on: !!into.on };
    if (!count) return { word: 'shortlist', on: false };
    if (count === 1 && onlyName) return { word: onlyName, on: true };
    return { word: count + (count === 1 ? ' list' : ' lists'), on: true };
  }

  // The line under a refused name: `problem` is the store's 'empty' or 'clash'.
  function nameProblemText(problem, name, lists) {
    if (problem === 'empty') return 'Give the list a name.';
    var folded = String(name).toLowerCase();
    var clash = lists.filter(function (l) { return l.name.toLowerCase() === folded; })[0];
    return 'There is already a list called “' + (clash ? clash.name : name) + '”.';
  }

  function linkText(lists) {
    if (!lists) return 'shortlists';
    return lists + (lists === 1 ? ' shortlist' : ' shortlists');
  }

  /* A list keeps portions, batches for a `makes:` recipe; the recipe page's
     scaler counts portions, or the things made (`scale`: { made, base }). */
  function scalerFromPortions(portions, scale) {
    return scale.made ? portions * scale.base : portions;
  }

  function portionsFromScaler(n, scale) {
    return scale.made ? n / scale.base : n;
  }

  function inListsText(count) {
    if (!count) return '';
    return 'in ' + count + (count === 1 ? ' list' : ' lists');
  }

  // Recipes a shared link names that this site does not have.
  function missingText(n) {
    if (!n) return '';
    return n === 1 ? '1 recipe in the link is not on this site, so it is left out.'
      : n + ' recipes in the link are not on this site, so they are left out.';
  }

  // The preview's choice for a list whose name is taken: `free` is the name
  // keeping both would give it.
  function clashChoices(name, free) {
    return {
      question: 'There is already a list called “' + name + '”.',
      both: 'keep both, this one as “' + free + '”',
      merge: 'add its recipes to “' + name + '” (portions on “' + name + '” stay)',
      skip: 'leave it out'
    };
  }

  function broughtText(count, kept) {
    if (!count) return 'Nothing brought in.';
    var what = count === 1 ? 'one list' : count + ' lists';
    return (kept ? 'Kept ' : 'Brought in ') + what + '.';
  }

  // What the live region says after a move; `to` counts from 0.
  function movedText(name, to, total) {
    return name + ' moved to ' + (to + 1) + ' of ' + total + '.';
  }

  function withQuery(url, key, value) {
    return url + (url.indexOf('?') === -1 ? '?' : '&') + key + '=' + encodeURIComponent(value);
  }

  return {
    EVERYTHING: EVERYTHING,
    rows: rows,
    cookingRows: cookingRows,
    ofText: ofText,
    shoppingLinkText: shoppingLinkText,
    resetQuestion: resetQuestion,
    overviewText: overviewText,
    listText: listText,
    neighbours: neighbours,
    countText: countText,
    shoppingEntries: shoppingEntries,
    buttonWords: buttonWords,
    linkText: linkText,
    nameProblemText: nameProblemText,
    scalerFromPortions: scalerFromPortions,
    portionsFromScaler: portionsFromScaler,
    inListsText: inListsText,
    movedText: movedText,
    missingText: missingText,
    clashChoices: clashChoices,
    broughtText: broughtText,
    intoUrl: function (indexUrl, id) { return withQuery(indexUrl, 'into', id); },
    // A list's own page: the shortlists page with `?list=<id>`.
    pageUrl: function (pageUrl, id) { return withQuery(pageUrl, 'list', id); },
    // The shopping page: every cook list, or with an id one list's.
    shoppingUrl: function (shoppingUrl, id) { return id ? withQuery(shoppingUrl, 'list', id) : shoppingUrl; },
    listUrl: function (recipeUrl, id) { return withQuery(recipeUrl, 'list', id); }
  };
});
