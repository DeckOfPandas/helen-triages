// shortlists-store.js: named shortlists (#1521), as HTF.lists. MANUAL §8.9.
// `core` is pure: every function takes a state and returns a new one, so the
// tests need no browser. The rest reads and writes the site's one key.
// A recipe on a list is cooking or still in the running; a stored item with
// no `cooking` is in the running. A change to a recipe's portions or cook
// list, from any page, notes it in `changed`; the shopping page unticks its
// lines everywhere before drawing (settle).
// localStorage only, one browser, no account (DECISIONS §8.3). Keys are only
// ever removed by name: every deckofpandas.github.io site shares the origin.

(function () {
  'use strict';

  var HTF = window.HTF;
  if (!HTF || !HTF.site) return;

  var EVERYTHING = 'everything';
  var NAME_MAX = 40;
  var MAX_PORTIONS = 99;

  // --- core ------------------------------------------------------------------

  function empty() {
    return { lists: [], next: 1, ticked: [], changed: [] };
  }

  function copy(state) {
    return {
      lists: state.lists.map(function (list) {
        return {
          id: list.id, name: list.name,
          items: list.items.map(itemCopy),
          ticked: list.ticked.slice()
        };
      }),
      next: state.next, ticked: state.ticked.slice(), changed: state.changed.slice()
    };
  }

  function noteChange(state, recipe) {
    if (recipe && state.changed.indexOf(recipe) === -1) state.changed.push(recipe);
  }

  // `made`: the number counts what the recipe makes, not portions (inMade).
  function newItem(recipe, count, cooking, made) {
    var item = { recipe: recipe, portions: clampPortions(count), cooking: cooking === true };
    if (made === true) item.made = true;
    return item;
  }

  function itemCopy(item) {
    return newItem(item.recipe, item.portions, item.cooking, item.made);
  }

  function hasMoved(old, recipe) {
    return Number(old && old[slugOf(recipe)]) > 0;
  }

  /* A recipe that moved from `serves:` to `makes:` says what it served in
     `old_portions:`, and `old` maps its slug to that. A number saved before
     the move is portions, so it is divided once, to the nearest whole and
     never below one; `made` on the item says it has been. */
  function inMade(old, recipe, count) {
    if (!hasMoved(old, recipe)) return clampPortions(count);
    return Math.max(1, Math.round(clampPortions(count) / Number(old[slugOf(recipe)])));
  }

  // Before a save: every number in a state already counts what is made.
  function markMade(state, old) {
    state.lists.forEach(function (list) {
      list.items.forEach(function (item) { if (hasMoved(old, item.recipe)) item.made = true; });
    });
    return state;
  }

  function cleanName(name) {
    return String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  }

  function find(state, id) {
    for (var i = 0; i < state.lists.length; i += 1) {
      if (state.lists[i].id === id) return state.lists[i];
    }
    return null;
  }

  // 'empty', 'clash' or '' for a name that may be used (exceptId: a rename).
  function nameProblem(state, name, exceptId) {
    if (!name) return 'empty';
    var folded = name.toLowerCase();
    var clash = state.lists.some(function (list) {
      return list.id !== exceptId && list.name.toLowerCase() === folded;
    });
    return clash ? 'clash' : '';
  }

  function create(state, rawName) {
    var name = cleanName(rawName);
    var problem = nameProblem(state, name);
    if (problem) return { state: state, error: problem };
    var next = copy(state);
    var id = 'l' + next.next;
    next.next += 1;
    next.lists.push({ id: id, name: name, items: [], ticked: [] });
    return { state: next, id: id };
  }

  function rename(state, id, rawName) {
    var name = cleanName(rawName);
    var problem = nameProblem(state, name, id);
    if (problem) return { state: state, error: problem };
    var next = copy(state);
    var list = find(next, id);
    if (list) list.name = name;
    return { state: next };
  }

  function remove(state, id) {
    var next = copy(state);
    next.lists = next.lists.filter(function (list) { return list.id !== id; });
    return next;
  }

  function clampPortions(value) {
    var n = Number(value);
    if (!isFinite(n)) return 1;
    n = Math.ceil(n * 2) / 2;
    return Math.min(MAX_PORTIONS, Math.max(0.5, n));
  }

  function setMember(state, id, recipe, on, defaultPortions) {
    var next = copy(state);
    var list = find(next, id);
    if (!list || !recipe) return next;
    var at = indexOfRecipe(list, recipe);
    if (on && at === -1) list.items.push(newItem(recipe, defaultPortions, false));
    if (!on && at !== -1) {
      if (list.items[at].cooking) noteChange(next, list.items[at].recipe);
      list.items.splice(at, 1);
    }
    return next;
  }

  // A recipe's last folder: drafts move between subfolders and get published,
  // and a list must still know them (tests/test_shortlists.py holds slugs unique).
  function slugOf(url) {
    return String(url).replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop();
  }

  function isDraft(url) {
    return /\/drafts\//.test(String(url));
  }

  // The exact address first, then the same slug.
  function indexOfRecipe(list, recipe) {
    var slug = slugOf(recipe);
    var bySlug = -1;
    for (var i = 0; i < list.items.length; i += 1) {
      if (list.items[i].recipe === recipe) return i;
      if (bySlug === -1 && slugOf(list.items[i].recipe) === slug) bySlug = i;
    }
    return bySlug;
  }

  /* A stored address as one of `known` (the build's recipe addresses): itself,
     else the recipe with its slug, a published one before a draft; null when
     this build has neither, and the store keeps it untouched. */
  function resolve(url, known) {
    if (known.indexOf(url) !== -1) return url;
    var slug = slugOf(url);
    var found = known.filter(function (k) { return slugOf(k) === slug; });
    var published = found.filter(function (k) { return !isDraft(k); });
    return published[0] || found[0] || null;
  }

  function setCooking(state, id, recipe, on) {
    var next = copy(state);
    var list = find(next, id);
    var at = list ? indexOfRecipe(list, recipe) : -1;
    if (at !== -1 && list.items[at].cooking !== !!on) {
      list.items[at].cooking = !!on;
      noteChange(next, list.items[at].recipe);
    }
    return next;
  }

  function cooking(state, id, recipe) {
    var list = find(state, id);
    var at = list ? indexOfRecipe(list, recipe) : -1;
    return at !== -1 && list.items[at].cooking;
  }

  // Every recipe on one list, or on every list (EVERYTHING), cooking or back.
  function setAllCooking(state, scope, on) {
    var next = copy(state);
    next.lists.forEach(function (list) {
      if (scope !== EVERYTHING && list.id !== scope) return;
      list.items.forEach(function (item) {
        if (item.cooking !== !!on) noteChange(next, item.recipe);
        item.cooking = !!on;
      });
    });
    return next;
  }

  // An item back on a list in front of `before` (a recipe on it), or at the
  // end: the undo of a remove. One already there is left as it is.
  function insertBefore(state, id, item, before) {
    var next = copy(state);
    var list = find(next, id);
    if (!list || !item || !item.recipe || indexOfRecipe(list, item.recipe) !== -1) return next;
    var at = before ? indexOfRecipe(list, before) : -1;
    var kept = itemCopy(item);
    if (at === -1) list.items.push(kept);
    else list.items.splice(at, 0, kept);
    if (kept.cooking) noteChange(next, kept.recipe);
    return next;
  }

  function setPortions(state, id, recipe, value) {
    var next = copy(state);
    var list = find(next, id);
    var at = list ? indexOfRecipe(list, recipe) : -1;
    if (at !== -1 && list.items[at].portions !== clampPortions(value)) {
      list.items[at].portions = clampPortions(value);
      if (list.items[at].cooking) noteChange(next, list.items[at].recipe);
    }
    return next;
  }

  function portions(state, id, recipe) {
    var list = find(state, id);
    var at = list ? indexOfRecipe(list, recipe) : -1;
    return at === -1 ? null : list.items[at].portions;
  }

  function listsWith(state, recipe) {
    return state.lists.filter(function (list) { return indexOfRecipe(list, recipe) !== -1; })
      .map(function (list) { return list.id; });
  }

  function moveInArray(array, from, to) {
    var target = Math.max(0, Math.min(array.length - 1, to));
    var moved = array.splice(from, 1)[0];
    array.splice(target, 0, moved);
  }

  function moveList(state, id, to) {
    var next = copy(state);
    var from = next.lists.indexOf(find(next, id));
    if (from !== -1) moveInArray(next.lists, from, to);
    return next;
  }

  // Shopping ticks: a list's own, or EVERYTHING's for the merged list.
  function tickedArray(state, scope) {
    if (scope === EVERYTHING) return state.ticked;
    var list = find(state, scope);
    return list ? list.ticked : null;
  }

  function setTicked(state, scope, rowKey, on) {
    var next = copy(state);
    var ticks = tickedArray(next, scope);
    if (!ticks || !rowKey) return next;
    var at = ticks.indexOf(rowKey);
    if (on && at === -1) ticks.push(rowKey);
    if (!on && at !== -1) ticks.splice(at, 1);
    return next;
  }

  function ticked(state, scope) {
    return (tickedArray(state, scope) || []).slice();
  }

  // The named rows, or with no names every row, in one scope.
  function untick(state, scope, rowKeys) {
    var next = copy(state);
    var ticks = tickedArray(next, scope);
    if (!ticks) return next;
    var keep = rowKeys ? ticks.filter(function (key) { return rowKeys.indexOf(key) === -1; }) : [];
    ticks.length = 0;
    keep.forEach(function (key) { ticks.push(key); });
    return next;
  }

  /* The changed recipes' shopping lines unticked in every scope, and the
     note cleared. `keysOf(recipe)` gives a recipe's line keys, from the
     build: only the shopping page has them. */
  function settle(state, keysOf) {
    if (!state.changed.length) return state;
    var keys = [];
    state.changed.forEach(function (recipe) { keys = keys.concat(keysOf(recipe) || []); });
    var next = untick(state, EVERYTHING, keys);
    next.lists.forEach(function (list) { next = untick(next, list.id, keys); });
    next.changed = [];
    return next;
  }

  // --- bringing lists in ---------------------------------------------------------

  // `name`, or "name (2)", "name (3)"... clashing with no list; the name is
  // cut to make room for the number, never the number dropped. A link with
  // no name brings in "Shared list".
  var UNNAMED = 'Shared list';
  function freeName(state, rawName) {
    var name = cleanName(rawName) || UNNAMED;
    if (!nameProblem(state, name)) return name;
    for (var n = 2; ; n += 1) {
      var tail = ' (' + n + ')';
      var tried = cleanName(name.slice(0, NAME_MAX - tail.length)) + tail;
      if (!nameProblem(state, tried)) return tried;
    }
  }

  /* Imported or kept lists, in one write. Each plan is { action, name, into,
     items: [{ recipe, portions }] }: 'new' adds a list at the end under a
     free name; 'merge' adds to list `into` the recipes it lacks, its own
     portions and cooking winning; 'skip' does nothing. An item may say
     `cooking`. */
  function bringIn(state, plans) {
    var next = copy(state);
    var ids = [];
    plans.forEach(function (plan) {
      var list = null;
      if (plan.action === 'new') {
        list = { id: 'l' + next.next, name: freeName(next, plan.name), items: [], ticked: [] };
        next.next += 1;
        next.lists.push(list);
      } else if (plan.action === 'merge') {
        list = find(next, plan.into);
      }
      if (!list) return;
      ids.push(list.id);
      (plan.items || []).forEach(function (item) {
        if (item && item.recipe && indexOfRecipe(list, item.recipe) === -1) {
          list.items.push(itemCopy(item));
          if (item.cooking === true) noteChange(next, item.recipe);
        }
      });
    });
    return { state: next, ids: ids };
  }

  // --- a stored record is untrusted input -------------------------------------
  // Each list is read on its own, so one bad list costs only itself. A
  // recipe held twice (a draft and its published self) is kept once, in the
  // first place, at its published address, cooking if either was.

  function fromRecord(raw, old) {
    var state = empty();
    var rescaled = [];
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.lists)) return state;
    var biggest = 0;
    raw.lists.forEach(function (rawList) {
      if (!rawList || typeof rawList !== 'object') return;
      var id = typeof rawList.id === 'string' && /^l\d+$/.test(rawList.id) ? rawList.id : '';
      var name = cleanName(rawList.name);
      if (!id || find(state, id) || nameProblem(state, name)) return;
      var list = { id: id, name: name, items: [], ticked: [] };
      (Array.isArray(rawList.items) ? rawList.items : []).forEach(function (item) {
        if (!item || typeof item.recipe !== 'string' || !item.recipe) return;
        var on = item.cooking === true;
        var at = indexOfRecipe(list, item.recipe);
        if (at === -1) {
          var moved = item.made !== true && hasMoved(old, item.recipe);
          var count = moved ? inMade(old, item.recipe, item.portions) : item.portions;
          list.items.push(newItem(item.recipe, count, on, moved || item.made));
          // 10 portions of a recipe for 8 is one turkey: a different amount to buy.
          if (moved && on && count * old[slugOf(item.recipe)] !== clampPortions(item.portions)) rescaled.push(item.recipe);
          return;
        }
        var kept = list.items[at];
        kept.cooking = kept.cooking || on;
        if (isDraft(kept.recipe) && !isDraft(item.recipe)) kept.recipe = item.recipe;
      });
      list.ticked = strings(rawList.ticked);
      state.lists.push(list);
      biggest = Math.max(biggest, Number(id.slice(1)));
    });
    state.next = Math.max(biggest + 1, Number(raw.next) || 0);
    state.ticked = strings(raw.ticked);
    state.changed = strings(raw.changed);
    rescaled.forEach(function (recipe) { noteChange(state, recipe); });
    return state;
  }

  function strings(raw) {
    var out = [];
    (Array.isArray(raw) ? raw : []).forEach(function (v) {
      if (typeof v === 'string' && v && out.indexOf(v) === -1) out.push(v);
    });
    return out;
  }

  var core = {
    EVERYTHING: EVERYTHING, NAME_MAX: NAME_MAX,
    empty: empty, fromRecord: fromRecord, cleanName: cleanName,
    create: create, rename: rename, remove: remove,
    setMember: setMember, setPortions: setPortions, portions: portions, listsWith: listsWith,
    setCooking: setCooking, cooking: cooking, setAllCooking: setAllCooking,
    insertBefore: insertBefore,
    slugOf: slugOf, resolve: resolve,
    moveList: moveList,
    setTicked: setTicked, ticked: ticked, untick: untick, settle: settle,
    freeName: freeName, bringIn: bringIn,
    inMade: inMade, markMade: markMade
  };

  // --- storage: the one place the key is named ----------------------------------

  var KEY = 'htf-lists-' + HTF.site + '-v1';

  // Removed by name on load (#1521): the keys this store replaced. Food only:
  // cocktails' single list is live until its own move.
  var OLD_KEYS = {
    food: [
      'htf-shortlist-food-v1', 'htf-shortlist-glasses-food-v1',
      'htf-shortlist-portions-food-v1', 'htf-shortlist-portions-food-v2',
      'htf-shortlist-batches-food-v1', 'htf-shortlist-ticked-food-v1',
      'htf-shortlists-food-v1'
    ]
  };

  var state = null;

  // { slug: old portions } for this build's moved recipes (_layouts/default.html).
  var OLD_PORTIONS = {};
  try {
    var meta = document.querySelector('meta[name="old-portions"]');
    OLD_PORTIONS = (meta && JSON.parse(meta.getAttribute('content'))) || {};
  } catch (e) { /* nothing converts */ }

  function load() {
    if (state) return state;
    var raw = null;
    try {
      (OLD_KEYS[HTF.site] || []).forEach(function (key) { localStorage.removeItem(key); });
      raw = JSON.parse(localStorage.getItem(KEY));
    } catch (e) { /* no lists, and the page works */ }
    state = fromRecord(raw, OLD_PORTIONS);
    return state;
  }

  function save(next) {
    state = markMade(next, OLD_PORTIONS);
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) { /* this visit still has it; tomorrow will not */ }
    return state;
  }

  function result(outcome) {
    if (!outcome.error) save(outcome.state);
    return { id: outcome.id, error: outcome.error };
  }

  HTF.lists = {
    core: core,
    KEY: KEY,
    EVERYTHING: EVERYTHING,
    NAME_MAX: NAME_MAX,
    UNNAMED: UNNAMED,
    // Forget what was read, so the next call reads the key again.
    refresh: function () { state = null; },
    all: function () { return copy(load()).lists; },
    get: function (id) { return find(copy(load()), id); },
    nameProblem: function (name, exceptId) { return nameProblem(load(), cleanName(name), exceptId); },
    create: function (name) { return result(create(load(), name)); },
    rename: function (id, name) { return result(rename(load(), id, name)); },
    remove: function (id) { save(remove(load(), id)); },
    setMember: function (id, recipe, on, defaultPortions) { save(setMember(load(), id, recipe, on, defaultPortions)); },
    setPortions: function (id, recipe, value) { save(setPortions(load(), id, recipe, value)); },
    portions: function (id, recipe) { return portions(load(), id, recipe); },
    listsWith: function (recipe) { return listsWith(load(), recipe); },
    moveList: function (id, to) { save(moveList(load(), id, to)); },
    setCooking: function (id, recipe, on) { save(setCooking(load(), id, recipe, on)); },
    cooking: function (id, recipe) { return cooking(load(), id, recipe); },
    setAllCooking: function (scope, on) { save(setAllCooking(load(), scope, on)); },
    insertBefore: function (id, item, before) { save(insertBefore(load(), id, item, before)); },
    setTicked: function (scope, rowKey, on) { save(setTicked(load(), scope, rowKey, on)); },
    ticked: function (scope) { return ticked(load(), scope); },
    untick: function (scope, rowKeys) { save(untick(load(), scope, rowKeys)); },
    settle: function (keysOf) { if (load().changed.length) save(settle(load(), keysOf)); },
    freeName: function (name) { return freeName(load(), name); },
    // For a link: whether a recipe's number takes the `made` mark, and what a
    // number without it comes to.
    hasMoved: function (recipe) { return hasMoved(OLD_PORTIONS, recipe); },
    inMade: function (recipe, count) { return inMade(OLD_PORTIONS, recipe, count); },
    // The ids written to, in the plans' order.
    bringIn: function (plans) {
      var outcome = bringIn(load(), plans);
      save(outcome.state);
      return outcome.ids;
    }
  };
})();
