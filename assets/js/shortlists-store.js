// shortlists-store.js: food's named shortlists and its menu, as HTF.lists.
// MANUAL §8.9. `core` is pure: every function takes a state and returns a
// new one, so the tests need no browser. The rest reads and writes the keys.
// The stored shape is the backup's: { version, menu, lists }, each list its
// name, `on_menu` and its recipes in order, each recipe a slug with its
// title, portions, `cook` and `crossed_out`. A list is known by its name and
// a recipe by its slug. Shopping ticks, the costs switch and the open list
// are kept in a key of their own and are in no backup.
// localStorage only, one browser, no account (DECISIONS §8.3). Keys are only
// ever removed by name: every deckofpandas.github.io site shares the origin.

(function () {
  'use strict';

  var HTF = window.HTF;
  if (!HTF || !HTF.site) return;

  var VERSION = 1;
  var NAME_MAX = 40;
  var MAX_PORTIONS = 99;
  var FIRST_LIST = 'Shortlist';
  var SLUG = /^[a-z0-9][a-z0-9-]*$/;

  // --- core ------------------------------------------------------------------

  function empty() {
    return { version: VERSION, menu: { name: '', show_list_names: true }, lists: [] };
  }

  function recipeCopy(r) {
    var out = { slug: r.slug, title: r.title || '' };
    if (r.portions > 0) out.portions = r.portions;
    if (r.cook === true) out.cook = true;
    if (r.crossed_out === true) out.crossed_out = true;
    if (r.in_batches === true) out.in_batches = true;
    return out;
  }

  function copy(state) {
    return {
      version: VERSION,
      menu: { name: state.menu.name, show_list_names: state.menu.show_list_names !== false },
      lists: state.lists.map(function (list) {
        return { name: list.name, on_menu: list.on_menu !== false, recipes: list.recipes.map(recipeCopy) };
      })
    };
  }

  function cleanName(name) {
    return String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  }

  function fold(name) {
    return String(name).toLowerCase();
  }

  function find(state, name) {
    var wanted = fold(name);
    for (var i = 0; i < state.lists.length; i += 1) {
      if (fold(state.lists[i].name) === wanted) return state.lists[i];
    }
    return null;
  }

  function at(list, slug) {
    if (!list) return -1;
    for (var i = 0; i < list.recipes.length; i += 1) {
      if (list.recipes[i].slug === slug) return i;
    }
    return -1;
  }

  // A recipe's last folder, lowercased: a draft that moves or is published
  // keeps it (tests/test_shortlists.py holds slugs unique).
  function slugOf(url) {
    return String(url).replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop().toLowerCase();
  }

  // `name`, or "name (2)", "name (3)"… where a list has it already; the name
  // is cut to make room for the number, never the number dropped.
  function freeName(state, rawName) {
    var name = cleanName(rawName) || FIRST_LIST;
    if (!find(state, name)) return name;
    for (var n = 2; ; n += 1) {
      var tail = ' (' + n + ')';
      var tried = cleanName(name.slice(0, NAME_MAX - tail.length)) + tail;
      if (!find(state, tried)) return tried;
    }
  }

  function clampPortions(value) {
    var n = Number(value);
    if (!isFinite(n) || n <= 0) return null;
    n = Math.ceil(n * 2) / 2;
    return Math.min(MAX_PORTIONS, Math.max(0.5, n));
  }

  /* A recipe that moved from `serves:` to `makes:` says what it served in
     `old_portions:`, and `old` maps its slug to that. A number from before
     the move is portions, so it is divided once, to the nearest whole and
     never below one; `in_batches` on the recipe says its number counts
     batches already. */
  function hasMoved(old, slug) {
    return Number(old && old[slug]) > 0;
  }

  function inBatches(old, slug, count) {
    var n = clampPortions(count);
    if (n === null || !hasMoved(old, slug)) return n;
    return Math.max(1, Math.round(n / Number(old[slug])));
  }

  // Before a save: every number in a state already counts batches.
  function markInBatches(state, old) {
    state.lists.forEach(function (list) {
      list.recipes.forEach(function (r) {
        if (hasMoved(old, r.slug) && r.portions > 0) r.in_batches = true;
      });
    });
    return state;
  }

  // --- lists -----------------------------------------------------------------

  // A new list at the end, under a name someone typed: an empty one and one
  // in use are refused, as a rename to either is. Only lists that arrive in a
  // batch take a number (`freeName`).
  function create(state, rawName) {
    var name = cleanName(rawName);
    if (!name) return { state: state, error: 'empty' };
    if (find(state, name)) return { state: state, error: 'clash' };
    var next = copy(state);
    next.lists.push({ name: name, on_menu: true, recipes: [] });
    return { state: next, name: name };
  }

  function rename(state, name, rawName) {
    var wanted = cleanName(rawName);
    if (!wanted) return { state: state, error: 'empty' };
    var next = copy(state);
    var list = find(next, name);
    if (!list) return { state: state, error: 'gone' };
    var other = find(next, wanted);
    if (other && other !== list) return { state: state, error: 'clash' };
    list.name = wanted;
    return { state: next, name: wanted };
  }

  function remove(state, name) {
    var next = copy(state);
    var gone = find(next, name);
    next.lists = next.lists.filter(function (list) { return list !== gone; });
    return next;
  }

  function moveInArray(array, from, to) {
    var target = Math.max(0, Math.min(array.length - 1, to));
    var moved = array.splice(from, 1)[0];
    array.splice(target, 0, moved);
  }

  function moveList(state, name, to) {
    var next = copy(state);
    var from = next.lists.indexOf(find(next, name));
    if (from !== -1) moveInArray(next.lists, from, to);
    return next;
  }

  function setOnMenu(state, name, on) {
    var next = copy(state);
    var list = find(next, name);
    if (list) list.on_menu = !!on;
    return next;
  }

  // --- a list's recipes ------------------------------------------------------

  // `recipe` is { slug, title, portions }. One already there is left alone.
  function add(state, name, recipe) {
    var next = copy(state);
    var list = find(next, name);
    if (!list || !recipe || !SLUG.test(String(recipe.slug)) || at(list, recipe.slug) !== -1) return next;
    var item = { slug: recipe.slug, title: cleanTitle(recipe.title) };
    var n = clampPortions(recipe.portions);
    if (n !== null) item.portions = n;
    list.recipes.push(item);
    return next;
  }

  function drop(state, name, slug) {
    var next = copy(state);
    var list = find(next, name);
    var i = at(list, slug);
    if (i !== -1) list.recipes.splice(i, 1);
    return next;
  }

  function change(state, name, slug, fn) {
    var next = copy(state);
    var list = find(next, name);
    var i = at(list, slug);
    if (i !== -1) fn(list.recipes[i]);
    return next;
  }

  // Ticking never moves anything: only the flag changes.
  function setCook(state, name, slug, on) {
    return change(state, name, slug, function (r) {
      if (on) r.cook = true; else delete r.cook;
    });
  }

  function setPortions(state, name, slug, value) {
    var n = clampPortions(value);
    return change(state, name, slug, function (r) { if (n !== null) r.portions = n; });
  }

  // Crossed out stays where it is, with its tick and portions, to put back.
  function setCrossedOut(state, name, slug, on) {
    return change(state, name, slug, function (r) {
      if (on) r.crossed_out = true; else delete r.crossed_out;
    });
  }

  function dropCrossedOut(state, name) {
    var next = copy(state);
    var list = find(next, name);
    if (list) list.recipes = list.recipes.filter(function (r) { return r.crossed_out !== true; });
    return next;
  }

  function moveRecipe(state, name, slug, to) {
    var next = copy(state);
    var list = find(next, name);
    var from = at(list, slug);
    if (from !== -1) moveInArray(list.recipes, from, to);
    return next;
  }

  /* Recipes off one list and onto the end of another, each with its tick,
     portions and crossing-out. Where the target holds a recipe already, the
     target's copy stays and the moved one is let go. */
  function moveTo(state, from, slugs, to) {
    var next = copy(state);
    var source = find(next, from);
    var target = find(next, to);
    if (!source || !target || source === target) return next;
    (slugs || []).forEach(function (slug) {
      var i = at(source, slug);
      if (i === -1) return;
      var moved = source.recipes.splice(i, 1)[0];
      if (at(target, slug) === -1) target.recipes.push(moved);
    });
    return next;
  }

  function listsWith(state, slug) {
    return state.lists.filter(function (list) { return at(list, slug) !== -1; })
      .map(function (list) { return list.name; });
  }

  // A known recipe's title where the store has none or an old one, so a
  // backup can name it on a site that lacks it. `titleOf(slug)` is the page's.
  function fillTitles(state, titleOf) {
    var next = copy(state);
    var changed = false;
    next.lists.forEach(function (list) {
      list.recipes.forEach(function (r) {
        var title = cleanTitle(titleOf(r.slug));
        if (title && title !== r.title) { r.title = title; changed = true; }
      });
    });
    return changed ? next : state;
  }

  // --- the menu --------------------------------------------------------------

  function setMenuName(state, rawName) {
    var next = copy(state);
    next.menu.name = cleanName(rawName);
    return next;
  }

  function setShowListNames(state, on) {
    var next = copy(state);
    next.menu.show_list_names = !!on;
    return next;
  }

  // --- reading: storage is lenient, a pasted backup is strict ----------------

  function cleanTitle(title) {
    return String(title == null ? '' : title).replace(/\s+/g, ' ').trim().slice(0, 200);
  }

  // One stored or pasted recipe, or null. A number with no `in_batches` on a
  // moved recipe is from before the move.
  function readRecipe(raw, old) {
    var slug = String((raw && raw.slug) || '').trim().toLowerCase();
    if (!SLUG.test(slug)) return null;
    var out = { slug: slug, title: cleanTitle(raw.title) };
    var n = raw.in_batches === true ? clampPortions(raw.portions) : inBatches(old, slug, raw.portions);
    if (n !== null) out.portions = n;
    if (raw.cook === true) out.cook = true;
    if (raw.crossed_out === true) out.crossed_out = true;
    if (n !== null && hasMoved(old, slug)) out.in_batches = true;
    return out;
  }

  function readMenu(raw) {
    var menu = raw && typeof raw === 'object' ? raw : {};
    return { name: cleanName(typeof menu.name === 'string' ? menu.name : ''),
      show_list_names: menu.show_list_names !== false };
  }

  // What the key holds, as a state. Each list is read on its own, so one bad
  // list costs only itself; a second list of one name takes a number.
  function fromRecord(raw, old) {
    var state = empty();
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.lists)) return state;
    state.menu = readMenu(raw.menu);
    raw.lists.forEach(function (rawList) {
      if (!rawList || typeof rawList !== 'object' || !cleanName(rawList.name)) return;
      var list = { name: freeName(state, rawList.name), on_menu: rawList.on_menu !== false, recipes: [] };
      (Array.isArray(rawList.recipes) ? rawList.recipes : []).forEach(function (rawRecipe) {
        var r = readRecipe(rawRecipe, old);
        if (r && at(list, r.slug) === -1) list.recipes.push(r);
      });
      state.lists.push(list);
    });
    return state;
  }

  /* A pasted backup as { state }, or { error } saying what is wrong with it:
     bad text changes nothing. A recipe named twice on one list is kept once. */
  function fromText(text, old) {
    var raw;
    try {
      raw = JSON.parse(text);
    } catch (e) {
      return { error: String(text || '').trim()
        ? 'The box does not hold a backup: paste the whole text, from the first { to the last }.'
        : 'The box is empty. Paste a backup into it first.' };
    }
    if (!raw || typeof raw !== 'object' || raw.version !== VERSION || !Array.isArray(raw.lists)) {
      return { error: 'That is not a shortlists backup: it needs "version": 1 and a "lists" array.' };
    }
    var state = empty();
    state.menu = readMenu(raw.menu);
    for (var i = 0; i < raw.lists.length; i += 1) {
      var rawList = raw.lists[i];
      var name = rawList && typeof rawList.name === 'string' ? cleanName(rawList.name) : '';
      if (!name) return { error: 'List ' + (i + 1) + ' in the box has no name.' };
      var list = { name: name, on_menu: rawList.on_menu !== false, recipes: [] };
      var recipes = Array.isArray(rawList.recipes) ? rawList.recipes : [];
      for (var j = 0; j < recipes.length; j += 1) {
        var r = readRecipe(recipes[j], old);
        if (!r) return { error: '“' + name + '” has a recipe without a usable slug.' };
        if (at(list, r.slug) === -1) list.recipes.push(r);
      }
      state.lists.push(list);
    }
    return { state: state };
  }

  function toText(state) {
    return JSON.stringify(copy(state), null, 2);
  }

  /* A backup's lists into what is here. Added: they go at the end, a name
     in use taking a number, and the menu here stays. Replacing: what is here
     goes, and the menu's name and switch come from the backup. */
  function bringIn(state, incoming, replace) {
    var next = replace ? empty() : copy(state);
    if (replace) next.menu = readMenu(incoming.menu);
    var names = [];
    incoming.lists.forEach(function (list) {
      var name = freeName(next, list.name);
      next.lists.push({ name: name, on_menu: list.on_menu !== false, recipes: list.recipes.map(recipeCopy) });
      names.push(name);
    });
    return { state: next, names: names };
  }

  /* What older versions left in this browser, as lists. `legacy.single` is
     the one shortlist's addresses, with its `portions` and `batches` maps:
     it becomes "Shortlist", everything ticked to cook, since that list was
     its own shopping list. `legacy.named` is the record of the named lists
     that were taken out, which follow in their order. */
  function fromLegacy(legacy, old) {
    var state = empty();
    var single = Array.isArray(legacy && legacy.single) ? legacy.single : [];
    var portions = (legacy && legacy.portions) || {};
    var batches = (legacy && legacy.batches) || {};
    var first = { name: FIRST_LIST, on_menu: true, recipes: [] };
    single.forEach(function (url) {
      if (typeof url !== 'string') return;
      var slug = slugOf(url);
      if (!SLUG.test(slug) || at(first, slug) !== -1) return;
      var r = { slug: slug, title: '', cook: true };
      // A batches entry counts batches already; a portions entry on a moved
      // recipe is from before the move.
      var n = clampPortions(batches[url]);
      if (n === null) n = inBatches(old, slug, portions[url]);
      if (n !== null) r.portions = n;
      first.recipes.push(r);
    });
    if (first.recipes.length) state.lists.push(first);

    var named = legacy && legacy.named;
    (named && Array.isArray(named.lists) ? named.lists : []).forEach(function (rawList) {
      if (!rawList || typeof rawList !== 'object' || !cleanName(rawList.name)) return;
      var list = { name: freeName(state, rawList.name), on_menu: true, recipes: [] };
      (Array.isArray(rawList.items) ? rawList.items : []).forEach(function (item) {
        if (!item || typeof item.recipe !== 'string') return;
        var r = readRecipe({ slug: slugOf(item.recipe), portions: item.portions,
          cook: item.cooking === true, in_batches: item.made === true }, old);
        if (r && at(list, r.slug) === -1) list.recipes.push(r);
      });
      state.lists.push(list);
    });
    return state;
  }

  var core = {
    VERSION: VERSION, NAME_MAX: NAME_MAX, FIRST_LIST: FIRST_LIST,
    empty: empty, cleanName: cleanName, find: find, slugOf: slugOf, freeName: freeName,
    create: create, rename: rename, remove: remove, moveList: moveList, setOnMenu: setOnMenu,
    add: add, drop: drop, setCook: setCook, setPortions: setPortions,
    setCrossedOut: setCrossedOut, dropCrossedOut: dropCrossedOut,
    moveRecipe: moveRecipe, moveTo: moveTo, listsWith: listsWith, fillTitles: fillTitles,
    setMenuName: setMenuName, setShowListNames: setShowListNames,
    fromRecord: fromRecord, fromText: fromText, toText: toText, bringIn: bringIn,
    fromLegacy: fromLegacy, inBatches: inBatches, hasMoved: hasMoved, markInBatches: markInBatches
  };

  // --- storage: the one place the keys are named -----------------------------

  var KEY = 'htf-lists-' + HTF.site + '-v2';
  var ASIDE_KEY = 'htf-lists-aside-' + HTF.site + '-v1';

  // What this store replaced, read once and then removed by name. Food only:
  // cocktails' single list is live.
  var NAMED_V1 = 'htf-lists-food-v1';
  var SINGLE = 'htf-shortlist-food-v1';
  var SINGLE_PORTIONS = 'htf-shortlist-portions-food-v2';
  var SINGLE_BATCHES = 'htf-shortlist-batches-food-v1';
  var SINGLE_TICKED = 'htf-shortlist-ticked-food-v1';
  var OLD_KEYS = {
    food: [
      SINGLE, 'htf-shortlist-glasses-food-v1',
      'htf-shortlist-portions-food-v1', SINGLE_PORTIONS,
      SINGLE_BATCHES, SINGLE_TICKED,
      'htf-shortlists-food-v1', NAMED_V1
    ]
  };

  var state = null;
  var aside = null;

  // { slug: old portions } for this build's moved recipes (_layouts/default.html).
  var OLD_PORTIONS = {};
  try {
    var meta = document.querySelector('meta[name="old-portions"]');
    OLD_PORTIONS = (meta && JSON.parse(meta.getAttribute('content'))) || {};
  } catch (e) { /* nothing converts */ }

  function readKey(key) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch (e) {
      return null;
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      // This visit still has it; tomorrow will not.
      return false;
    }
  }

  function strings(raw) {
    var out = [];
    (Array.isArray(raw) ? raw : []).forEach(function (v) {
      if (typeof v === 'string' && v && out.indexOf(v) === -1) out.push(v);
    });
    return out;
  }

  /* The first load after an older version: its lists become this store's,
     and only once they are written are the old keys removed. A browser that
     refuses the write keeps the old keys for the next visit. */
  function migrate() {
    var hasOld = false;
    try {
      hasOld = (OLD_KEYS[HTF.site] || []).some(function (key) { return localStorage.getItem(key) !== null; });
    } catch (e) { /* no storage: nothing to bring over */ }
    if (!hasOld) return empty();
    var next = fromLegacy({
      single: readKey(SINGLE), portions: readKey(SINGLE_PORTIONS),
      batches: readKey(SINGLE_BATCHES), named: readKey(NAMED_V1)
    }, OLD_PORTIONS);
    var ticked = strings(readKey(SINGLE_TICKED));
    if (!write(KEY, markInBatches(next, OLD_PORTIONS))) return next;
    if (ticked.length) write(ASIDE_KEY, { ticked: ticked });
    removeOld();
    return next;
  }

  function removeOld() {
    try {
      (OLD_KEYS[HTF.site] || []).forEach(function (key) { localStorage.removeItem(key); });
    } catch (e) { /* they stay, and are read again next time */ }
  }

  function load() {
    if (state) return state;
    var raw = null;
    var present = false;
    try {
      var text = localStorage.getItem(KEY);
      present = text !== null;
      raw = present ? JSON.parse(text) : null;
    } catch (e) { /* no lists, and the page works */ }
    if (present) {
      state = fromRecord(raw, OLD_PORTIONS);
      removeOld();
    } else {
      state = migrate();
    }
    return state;
  }

  function announce() {
    if (typeof document !== 'undefined' && document.dispatchEvent && typeof CustomEvent === 'function') {
      document.dispatchEvent(new CustomEvent('htf:lists-change'));
    }
  }

  function save(next) {
    if (next === state) return state;
    state = markInBatches(next, OLD_PORTIONS);
    write(KEY, state);
    announce();
    return state;
  }

  function result(outcome) {
    if (!outcome.error) save(outcome.state);
    return { name: outcome.name, error: outcome.error };
  }

  // --- beside the lists: ticks, the costs switch, the open list --------------

  function loadAside() {
    if (aside) return aside;
    var raw = readKey(ASIDE_KEY);
    raw = raw && typeof raw === 'object' ? raw : {};
    var seen = null;
    if (raw.seen && typeof raw.seen === 'object') {
      seen = {};
      Object.keys(raw.seen).forEach(function (slug) {
        if (typeof raw.seen[slug] === 'number') seen[slug] = raw.seen[slug];
      });
    }
    aside = { costs: raw.costs === true, open: typeof raw.open === 'string' ? raw.open : '',
      ticked: strings(raw.ticked), seen: seen };
    return aside;
  }

  function saveAside() {
    write(ASIDE_KEY, aside);
  }

  /* Shopping ticks, settled against what the menu now buys: `now` maps each
     recipe on it to how much of it is cooked, and `keysOf(slug)` gives its
     lines. A recipe whose amount has changed since the list was last drawn,
     from any page, has its lines unticked. */
  function settleTicks(previous, ticked, now, keysOf) {
    if (!previous) return ticked.slice();
    var gone = [];
    Object.keys(previous).concat(Object.keys(now)).forEach(function (slug) {
      if (previous[slug] !== now[slug]) gone = gone.concat(keysOf(slug) || []);
    });
    return ticked.filter(function (key) { return gone.indexOf(key) === -1; });
  }
  core.settleTicks = settleTicks;

  HTF.lists = {
    core: core,
    KEY: KEY,
    NAME_MAX: NAME_MAX,
    FIRST_LIST: FIRST_LIST,
    slugOf: slugOf,
    // Whether a storage key is one of this store's.
    owns: function (key) { return key === KEY || key === ASIDE_KEY; },
    // Forget what was read, so the next call reads the keys again.
    refresh: function () { state = null; aside = null; },
    state: function () { return copy(load()); },
    all: function () { return copy(load()).lists; },
    get: function (name) { return find(copy(load()), name); },
    menu: function () { return copy(load()).menu; },
    listsWith: function (slug) { return listsWith(load(), slug); },
    create: function (name) { return result(create(load(), name)); },
    rename: function (name, to) { return result(rename(load(), name, to)); },
    remove: function (name) { save(remove(load(), name)); },
    moveList: function (name, to) { save(moveList(load(), name, to)); },
    setOnMenu: function (name, on) { save(setOnMenu(load(), name, on)); },
    add: function (name, recipe) { save(add(load(), name, recipe)); },
    drop: function (name, slug) { save(drop(load(), name, slug)); },
    setCook: function (name, slug, on) { save(setCook(load(), name, slug, on)); },
    setPortions: function (name, slug, n) { save(setPortions(load(), name, slug, n)); },
    setCrossedOut: function (name, slug, on) { save(setCrossedOut(load(), name, slug, on)); },
    dropCrossedOut: function (name) { save(dropCrossedOut(load(), name)); },
    moveRecipe: function (name, slug, to) { save(moveRecipe(load(), name, slug, to)); },
    moveTo: function (from, slugs, to) { save(moveTo(load(), from, slugs, to)); },
    fillTitles: function (titleOf) { save(fillTitles(load(), titleOf)); },
    setMenuName: function (name) { save(setMenuName(load(), name)); },
    setShowListNames: function (on) { save(setShowListNames(load(), on)); },
    text: function () { return toText(load()); },
    // A pasted backup read and not kept: { state } or { error }.
    read: function (text) { return fromText(text, OLD_PORTIONS); },
    // The names its lists were given, in their order.
    bringIn: function (incoming, replace) {
      var outcome = bringIn(load(), incoming, replace);
      save(outcome.state);
      return outcome.names;
    },
    // For a link: what a number from before a recipe's move comes to.
    inBatches: function (slug, count) { return inBatches(OLD_PORTIONS, slug, count); },
    aside: {
      costs: function () { return loadAside().costs; },
      setCosts: function (on) { loadAside().costs = !!on; saveAside(); },
      open: function () { return loadAside().open; },
      setOpen: function (name) { loadAside().open = String(name || ''); saveAside(); },
      ticked: function () { return loadAside().ticked.slice(); },
      setTicked: function (key, on) {
        var a = loadAside();
        var i = a.ticked.indexOf(key);
        if (on && i === -1) a.ticked.push(key);
        if (!on && i !== -1) a.ticked.splice(i, 1);
        saveAside();
      },
      untickAll: function () { loadAside().ticked = []; saveAside(); },
      settle: function (now, keysOf) {
        var a = loadAside();
        a.ticked = settleTicks(a.seen, a.ticked, now, keysOf);
        a.seen = now;
        saveAside();
      }
    }
  };
})();
