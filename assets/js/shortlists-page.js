// shortlists-page.js: the DOM of food/shortlists.html (#1521). MANUAL §8.9.
// The lists are HTF.lists, the words HTF.listsView, the recipes and their
// shopping lines HTF.listsShop, and links HTF.listsShare: this file draws
// and listens.
//
// The address decides the page: the overview (what is cooking on every
// list), a list's own page at `?list=<id>` (choosing), or a shared link's
// `?shortlist=…`, which keeps nothing until asked. The shopping list is its
// own page, food/shortlists-shopping.html.

(function () {
  'use strict';

  var HTF = window.HTF;
  var root = document.querySelector('[data-shortlists]');
  if (!HTF || !HTF.lists || !HTF.listsView || !HTF.listsShop || !HTF.listsShare || !root) return;

  var lists = HTF.lists;
  var V = HTF.listsView;
  var EVERYTHING = V.EVERYTHING;
  var esc = HTF.escapeHtml;
  var data = HTF.listsShop(root);
  var shop = data.shop;

  var indexUrl = root.getAttribute('data-index-url') || '';
  var shoppingUrl = root.getAttribute('data-shopping-url') || '';
  var overviewUrl = location.pathname;
  var crumbsEl = root.querySelector('[data-shortlists-crumbs]');
  var headEl = root.querySelector('[data-shortlists-head]');
  var summaryEl = root.querySelector('[data-shortlists-summary]');
  var overviewEl = root.querySelector('[data-shortlists-overview]');
  var contentsEl = root.querySelector('[data-shortlists-contents]');
  var newBtn = root.querySelector('[data-shortlists-new]');
  var arrangeBtn = root.querySelector('[data-shortlists-arrange]');
  var newProblem = root.querySelector('[data-shortlists-new-problem]');
  var body = root.querySelector('[data-shortlists-body]');
  var pagerEl = root.querySelector('[data-shortlists-pager]');
  var shareEl = root.querySelector('[data-shortlists-share]');
  var dialog = root.querySelector('[data-shortlists-delete]');
  var resetDialog = root.querySelector('[data-shortlists-reset]');
  var live = root.querySelector('[data-shortlists-live]');
  var pageTitle = document.title;

  var renaming = false;
  var adding = false;
  var arranging = false;      // the overview's lists
  var arrangingCooking = false;

  function announce(text) {
    live.textContent = '';
    setTimeout(function () { live.textContent = text; }, 50);
  }

  function nameOf(id) {
    var list = lists.get(id);
    return list ? list.name : '';
  }

  function problemText(problem, name) {
    return V.nameProblemText(problem, name, lists.all());
  }

  function listHref(id) {
    return V.pageUrl(overviewUrl, id);
  }

  // A list's colour is a class, `list-hue-N`; the stylesheet holds the hues.
  function hueClass(hue) {
    return hue < 0 ? '' : ' list-hue-' + hue;
  }

  // --- which page --------------------------------------------------------------

  var share = HTF.listsShare;
  var bySlug = {};
  Object.keys(data.titles).forEach(function (url) { bySlug[share.slugOf(url)] = url; });

  // A read link's slugs as this site's recipes, at the link's portions or
  // each recipe's own, cooking as the link says; `missing` counts the slugs
  // the site lacks.
  function resolveLink(read) {
    var items = [];
    var missing = 0;
    read.items.forEach(function (item) {
      var url = bySlug[item.slug];
      if (!url) { missing += 1; return; }
      items.push({ recipe: url, portions: item.portions || shop.defaultCount(url), cooking: item.cooking === true });
    });
    return { name: read.name, items: items, missing: missing };
  }

  var fromLink = share.read(location.search);
  var shared = fromLink ? resolveLink(fromLink) : null;
  var listId = shared ? '' : ((/[?&]list=([a-z0-9]+)/.exec(location.search) || [])[1] || '');

  function sharedName() {
    return shared.name || lists.UNNAMED;
  }

  // --- the cards -----------------------------------------------------------------
  // The index's rows, cloned once each from the page's <template> and kept, so
  // a redraw moves a card rather than making a new one under an open picker.

  var cardTemplate = document.querySelector('template[data-shortlists-cards]');
  var cards = {};
  if (cardTemplate) {
    Array.prototype.forEach.call(cardTemplate.content.querySelectorAll('li[data-url]'), function (li) {
      cards[li.getAttribute('data-url')] = li;
    });
  }

  function cardFor(siteUrl) {
    var card = cards[siteUrl];
    if (card && card.ownerDocument !== document) {
      card = cards[siteUrl] = document.importNode(card, true);
      card.removeAttribute('data-url');
      card.setAttribute('data-card', siteUrl);
      var btn = card.querySelector('.btn-shortlist');
      if (btn) btn.setAttribute('data-shortlist-quiet', '');
    }
    return card || null;
  }

  // A grip, dragged (drag-reorder.js) or focused and moved with the arrows.
  function gripHtml(name) {
    return '<button type="button" class="reorder-grip" data-reorder-grip aria-label="' +
      esc('move ' + name) + '" aria-describedby="shortlists-move-help"></button>';
  }

  // The recipe page's − box +, the same shape (shared/_rule.scss's scale-step).
  function stepperHtml(site, n, stored, id) {
    var name = data.titles[site];
    return '<span class="shortlists-stepper">' +
      '<button type="button" class="shortlists-step" data-step="-1" aria-label="' + esc('one fewer: ' + name) + '"' +
      (shop.stepCount(site, n, -1) === n ? ' disabled' : '') + '>&minus;</button>' +
      shop.boxHtml(site, n, 'data-list="' + esc(id) + '"') +
      '<button type="button" class="shortlists-step" data-step="1" aria-label="' + esc('one more: ' + name) + '"' +
      (shop.stepCount(site, n, 1) === n ? ' disabled' : '') + '>+</button></span>';
  }

  // What sits under a card: "cook this", or the count and "put back".
  function controlsHtml(item, site, id) {
    var name = data.titles[site];
    if (!item.cooking) {
      return '<button type="button" class="shortlists-cook" data-cook aria-label="' +
        esc('cook ' + name) + '">cook this</button>';
    }
    var n = shop.count(site, item.portions);
    var count = shop.boxHtml(site, n) ? stepperHtml(site, n, item.recipe, id) +
      '<span class="shortlists-unit">' + esc(shop.unitText(site, n)) + '</span>' : '';
    return count + '<button type="button" class="shortlists-text-button shortlists-put-back" data-put-back ' +
      'aria-label="' + esc('put ' + name + ' back') + '">put back</button>';
  }

  function placeCard(slot, item, site, id, controls) {
    var card = cardFor(site);
    if (!card) return;
    var old = card.querySelector('.shortlists-card-controls');
    if (old) old.remove();
    var oldGrip = card.querySelector('.reorder-grip');
    if (oldGrip) oldGrip.remove();
    card.removeAttribute('data-reorder-item');
    card.setAttribute('data-stored', item.recipe);
    if (controls) {
      var div = document.createElement('div');
      div.className = 'shortlists-card-controls';
      div.setAttribute('data-list', id);
      div.setAttribute('data-url', item.recipe);
      div.innerHTML = controlsHtml(item, site, id);
      card.appendChild(div);
    }
    if (controls && arrangingCooking && item.cooking) {
      card.setAttribute('data-reorder-item', '');
      card.insertAdjacentHTML('afterbegin', gripHtml(data.titles[site]));
    }
    slot.appendChild(card);
  }

  // --- a card that changed group leaves its place held ---------------------------
  // Until the page is left, a placeholder of the card's height holds its old
  // place, with "undo": nothing below it moves under a thumb.

  var ghosts = {};

  // After "cook all of these" or "put all back": the list's picks and ticks
  // from before, with one "undo" above the groups until anything else changes.
  var bulk = null;

  function bulkHtml() {
    return '<p class="shortlists-bulk-undo"><span class="shortlists-ghost-text">' + esc(bulk.text) +
      '</span> <button type="button" class="shortlists-text-button" data-undo-all>undo</button></p>';
  }

  function ghostHtml(stored, ghost) {
    return '<li class="shortlists-ghost" data-ghost="' + esc(stored) + '" style="min-height:' + ghost.height + 'px">' +
      '<span class="shortlists-ghost-text">' + esc(ghost.title + (ghost.group === 'running' ? ': cooking' : ': back in the running')) +
      '</span> <button type="button" class="shortlists-text-button" data-undo>undo</button></li>';
  }

  // --- the heading -----------------------------------------------------------------

  function markedName(name) {
    return '<span class="shortlists-marked">' + esc(name) + '</span>';
  }

  function bandHtml(hues) {
    return '<span class="shortlists-band" aria-hidden="true">' +
      hues.map(function (hue) { return '<span class="' + hueClass(hue).trim() + '"></span>'; }).join('') +
      '</span>';
  }

  function headingHtml(classes, inner) {
    return '<h1 class="shortlists-heading' + classes + '" id="shortlists-heading" tabindex="-1">' + inner + '</h1>';
  }

  function renameFormHtml(list) {
    return '<form class="shortlists-name-form" data-rename-form>' +
      '<label class="shortlists-name-label" for="shortlists-rename-name">Rename ' + esc(list.name) + '</label>' +
      '<span class="shortlists-name-row">' +
      '<input type="text" id="shortlists-rename-name" class="shortlists-name-input" maxlength="' +
      lists.NAME_MAX + '" value="' + esc(list.name) + '" autocomplete="off" spellcheck="false" ' +
      'aria-describedby="shortlists-rename-problem">' +
      '<button type="submit" class="shortlists-text-button">save</button>' +
      '<button type="button" class="shortlists-text-button" data-rename-cancel>cancel</button>' +
      '</span><span class="shortlists-name-problem" id="shortlists-rename-problem" aria-live="polite"></span>' +
      '</form>';
  }

  // "shortlists / <name> ▾": the ▾ shows every list as a link, this one marked.
  function crumbsHtml(current, currentId) {
    return '<a class="shortlists-crumb" href="' + esc(overviewUrl) + '">shortlists</a>' +
      '<span class="shortlists-crumb-sep" aria-hidden="true">/</span>' +
      '<span class="shortlists-crumb-current">' + esc(current) + '</span>' +
      '<button type="button" class="shortlists-crumb-more" aria-expanded="false" aria-controls="shortlists-menu" ' +
      'aria-label="your lists" data-crumb-more></button>' +
      '<ul class="shortlists-menu" id="shortlists-menu" hidden>' +
      lists.all().map(function (list) {
        return '<li class="' + hueClass(V.hueOf(list.id)).trim() + '"><a href="' + esc(listHref(list.id)) + '"' +
          (list.id === currentId ? ' aria-current="page"' : '') + '>' + esc(list.name) + '</a></li>';
      }).join('') + '</ul>';
  }

  function closeMenu(refocus) {
    var more = crumbsEl.querySelector('[data-crumb-more]');
    if (!more || more.getAttribute('aria-expanded') !== 'true') return;
    more.setAttribute('aria-expanded', 'false');
    crumbsEl.querySelector('.shortlists-menu').hidden = true;
    if (refocus) more.focus();
  }

  crumbsEl.addEventListener('click', function (ev) {
    var more = ev.target.closest('[data-crumb-more]');
    if (!more) return;
    var open = more.getAttribute('aria-expanded') !== 'true';
    more.setAttribute('aria-expanded', String(open));
    crumbsEl.querySelector('.shortlists-menu').hidden = !open;
    if (open) {
      var first = crumbsEl.querySelector('.shortlists-menu a');
      if (first) first.focus();
    }
  });

  crumbsEl.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') closeMenu(true);
  });

  document.addEventListener('click', function (ev) {
    if (!crumbsEl.contains(ev.target)) closeMenu(false);
  });

  // --- the overview: what is cooking ---------------------------------------------------

  function cookingNamesHtml(list) {
    var names = list.items.filter(function (item) { return item.cooking; }).map(function (item) {
      var site = data.resolve(item.recipe);
      var title = data.title(item.recipe);
      return '<li>' + (site ? '<a href="' + esc(V.listUrl(data.hrefs[site], list.id)) + '">' + esc(title) + '</a>' : esc(title)) + '</li>';
    });
    return names.length ? '<ul class="shortlists-line-cooking">' + names.join('') + '</ul>' : '';
  }

  function lineHtml(list) {
    var picked = list.items.some(function (item) { return item.cooking; });
    return '<li class="shortlists-line' + (picked ? '' : ' shortlists-line--quiet') + hueClass(V.hueOf(list.id)) +
      '" data-id="' + esc(list.id) + '"' + (arranging ? ' data-reorder-item' : '') + '>' +
      (arranging ? gripHtml(list.name) : '<span></span>') +
      '<span class="shortlists-mark" aria-hidden="true"></span>' +
      '<a class="shortlists-line-name" href="' + esc(listHref(list.id)) + '">' + esc(list.name) + '</a>' +
      '<span class="shortlists-line-count">' + V.ofText(list) + '</span>' +
      (arranging ? '' : cookingNamesHtml(list)) + '</li>';
  }

  // The blank line "+ new list" adds, typed on directly.
  function newLineHtml() {
    return '<li class="shortlists-line shortlists-line--new"><span></span>' +
      '<span class="shortlists-mark" aria-hidden="true"></span>' +
      '<span class="shortlists-line-name">' +
      '<label class="visually-hidden" for="shortlists-new-name">Name your new list, then press Enter</label>' +
      '<input type="text" id="shortlists-new-name" class="shortlists-new-input" maxlength="' + lists.NAME_MAX +
      '" placeholder="name your new list" autocomplete="off" spellcheck="false" enterkeyhint="done" ' +
      'aria-describedby="shortlists-new-problem"></span><span></span></li>';
  }

  function renderContents() {
    var all = lists.all();
    contentsEl.innerHTML = all.map(lineHtml).join('') + (adding ? newLineHtml() : '');
    contentsEl.classList.toggle('is-arranging', arranging);
    arrangeBtn.hidden = all.length < 2;
    arrangeBtn.textContent = arranging ? 'done' : 'arrange';
    arrangeBtn.setAttribute('aria-pressed', String(arranging));
    newBtn.hidden = arranging;
  }

  function cookingCount(scope) {
    return V.cookingRows(lists.all(), scope).length;
  }

  function renderOverview() {
    var all = lists.all();
    document.title = pageTitle;
    crumbsEl.hidden = true;
    headEl.innerHTML = headingHtml(' shortlists-heading--everything',
      '<span class="shortlists-marked shortlists-marked--band">shortlists' +
      (all.length ? bandHtml(all.map(function (list) { return V.hueOf(list.id); })) : '') + '</span>');
    var n = cookingCount(EVERYTHING);
    summaryEl.innerHTML = !all.length ? '' : n ?
      '<a class="shortlists-shopping-link" href="' + esc(shoppingUrl) + '">' + esc(V.shoppingLinkText(n)) + ' →</a>' +
      ' <button type="button" class="shortlists-text-button" data-reset>put everything back</button>' :
      'Nothing is marked to cook yet. Open a list to choose.';
    summaryEl.hidden = !all.length;
    overviewEl.hidden = false;
    renderContents();
    body.innerHTML = all.length ? '' : '<p class="shortlists-empty">No shortlists yet. Start one with “+ new list”.</p>';
    pagerEl.hidden = true;
    shareEl.hidden = false;
    renderShare();
  }

  // --- a list's page: choosing ------------------------------------------------------

  function groupHtml(kind, heading, actions) {
    return '<section class="shortlists-group shortlists-group--' + kind + '">' +
      '<h2 class="shortlists-subheading">' + heading + actions + '</h2>' +
      '<ul class="recipe-list recipe-related shortlists-cards" data-group="' + kind + '"></ul>' +
      '<ul class="shortlists-absent" data-absent="' + kind + '"></ul></section>';
  }

  function fillGroup(list, kind) {
    var slot = body.querySelector('[data-group="' + kind + '"]');
    var absent = body.querySelector('[data-absent="' + kind + '"]');
    if (!slot) return;
    var cooking = kind === 'cooking';
    list.items.forEach(function (item) {
      var ghost = ghosts[item.recipe];
      if ((item.cooking === true) !== cooking) {
        if (ghost && ghost.group === kind) slot.insertAdjacentHTML('beforeend', ghostHtml(item.recipe, ghost));
        return;
      }
      var site = data.resolve(item.recipe);
      if (site && cards[site]) placeCard(slot, item, site, list.id, true);
      else absent.insertAdjacentHTML('beforeend', '<li>' + esc(data.title(item.recipe)) +
        ' <span class="shopping-list-yield-missing">is not on this build of the site</span></li>');
    });
  }

  function renderList(list) {
    document.title = list.name + ' · ' + pageTitle;
    crumbsEl.innerHTML = crumbsHtml(list.name, list.id);
    crumbsEl.hidden = false;
    headEl.innerHTML = headingHtml(hueClass(V.hueOf(list.id)), markedName(list.name)) +
      '<span class="shortlists-actions">' +
      '<button type="button" class="shortlists-text-button" data-rename aria-label="rename ' + esc(list.name) + '">rename</button>' +
      '<button type="button" class="shortlists-text-button" data-delete aria-label="delete ' + esc(list.name) + '">delete</button>' +
      '<button type="button" class="shortlists-text-button" data-share-list aria-label="copy a link to ' + esc(list.name) + '">share</button>' +
      '</span>' + (renaming ? renameFormHtml(list) : '');
    var n = list.items.filter(function (item) { return item.cooking; }).length;
    summaryEl.innerHTML = 'cooking ' + esc(V.ofText(list)) +
      (n ? ' · <a class="shortlists-shopping-link" href="' + esc(V.shoppingUrl(shoppingUrl, list.id)) + '">shopping list →</a>' : '');
    summaryEl.hidden = !list.items.length;
    overviewEl.hidden = true;
    var running = list.items.length - n;
    var hasGhost = function (kind) {
      return list.items.some(function (item) { var g = ghosts[item.recipe]; return g && g.group === kind; });
    };
    if (bulk && bulk.list !== list.id) bulk = null;
    if (!list.items.length) {
      body.innerHTML = '<p class="shortlists-empty">Nothing on ' + esc(list.name) + ' yet.</p>' +
        '<p class="shortlists-browse"><a class="shortlists-link" href="' +
        esc(V.intoUrl(indexUrl, list.id)) + '">Browse recipes to fill it</a></p>';
    } else {
      body.innerHTML = (bulk ? bulkHtml() : '') +
        (n || hasGhost('cooking') ? groupHtml('cooking', 'cooking',
          (n > 1 ? ' <button type="button" class="shortlists-text-button" data-arrange-cooking aria-pressed="' +
            arrangingCooking + '">' + (arrangingCooking ? 'done' : 'arrange') + '</button>' : '') +
          (n && !arrangingCooking ? ' <button type="button" class="shortlists-text-button" data-put-all-back>put all back</button>' : '')) : '') +
        (running || hasGhost('running') ? groupHtml('running', 'still in the running',
          running ? ' <button type="button" class="shortlists-text-button" data-cook-all>cook all of these</button>' : '') : '');
      fillGroup(list, 'cooking');
      fillGroup(list, 'running');
      if (HTF.shortlistPicker) HTF.shortlistPicker.paint(body);
    }
    var near = V.neighbours(lists.all(), list.id);
    pagerEl.innerHTML = (near.previous ? '<a class="shortlists-pager-link" rel="prev" href="' + esc(listHref(near.previous.id)) +
      '">← ' + esc(near.previous.name) + '</a>' : '<span></span>') +
      (near.next ? '<a class="shortlists-pager-link shortlists-pager-link--next" rel="next" href="' +
        esc(listHref(near.next.id)) + '">' + esc(near.next.name) + ' →</a>' : '');
    pagerEl.hidden = !near.previous && !near.next;
    shareEl.hidden = true;
  }

  function renderShared() {
    document.title = sharedName() + ' · ' + pageTitle;
    crumbsEl.innerHTML = crumbsHtml('shared: ' + sharedName(), '');
    crumbsEl.hidden = false;
    headEl.innerHTML = headingHtml('', markedName(sharedName()));
    summaryEl.textContent = V.countText(shared.items.length);
    summaryEl.hidden = false;
    overviewEl.hidden = true;
    body.innerHTML = '<p class="shortlists-shared-note">Sent to you as a link. Nothing here is kept until you keep it.</p>' +
      '<p class="shortlists-shared-actions">' +
      '<button type="button" class="shortlists-text-button" data-keep-shared>keep these</button>' +
      '<button type="button" class="shortlists-text-button" data-drop-shared>not now</button></p>' +
      (shared.missing ? '<p class="shortlists-count">' + esc(V.missingText(shared.missing)) + '</p>' : '') +
      '<ul class="recipe-list recipe-related shortlists-cards" data-group="shared"></ul>';
    var slot = body.querySelector('[data-group="shared"]');
    shared.items.forEach(function (item) { placeCard(slot, item, item.recipe, '', false); });
    if (HTF.shortlistPicker) HTF.shortlistPicker.paint(slot);
    pagerEl.hidden = true;
    shareEl.hidden = true;
  }

  function render() {
    var list = listId ? lists.get(listId) : null;
    if (listId && !list) {
      // Gone, from this page or another: the overview, at its own address.
      listId = '';
      if (window.history && history.replaceState) history.replaceState(null, '', overviewUrl);
    }
    if (shared) renderShared();
    else if (list) renderList(list);
    else renderOverview();
    if (HTF.tagShapes) HTF.tagShapes();
  }

  // A card's own button (shortlist-picker.js) can move its recipe or take it off.
  document.addEventListener('htf:lists-change', render);

  // --- cooking or back ---------------------------------------------------------------
  // A change makes a new shop for the recipe's lines, on its list and overall.

  function untickLines(id, stored) {
    var keys = data.lineKeys(stored);
    lists.untick(id, keys);
    lists.untick(EVERYTHING, keys);
  }

  // Turn one recipe, keeping the screen still: its placeholder lands where
  // the card was, and focus goes to the placeholder's "undo".
  function turn(id, stored, on, fromEl) {
    var card = fromEl.closest('li');
    var top = card.getBoundingClientRect().top;
    var title = data.title(stored);
    if (ghosts[stored] && ghosts[stored].group === (on ? 'cooking' : 'running')) {
      delete ghosts[stored];          // undone: the card takes its place again
    } else {
      ghosts[stored] = { group: on ? 'running' : 'cooking', height: card.offsetHeight, title: title };
    }
    bulk = null;
    lists.setCooking(id, stored, on);
    untickLines(id, stored);
    render();
    var held = body.querySelector('[data-ghost="' + cssString(stored) + '"]');
    var back = held || body.querySelector('[data-stored="' + cssString(stored) + '"]');
    if (back) {
      window.scrollBy(0, back.getBoundingClientRect().top - top);
      var focus = held ? held.querySelector('[data-undo]') :
        back.querySelector(on ? '[data-put-back]' : '[data-cook]');
      if (focus) focus.focus({ preventScroll: true });
    }
    var list = lists.get(id);
    announce(title + (on ? ': cooking. ' : ': back in the running. ') + 'Cooking ' + V.ofText(list) + '.');
  }

  function cssString(text) {
    return String(text).replace(/["\\]/g, '\\$&');
  }

  body.addEventListener('click', function (ev) {
    var cook = ev.target.closest('[data-cook]');
    var putBack = ev.target.closest('[data-put-back]');
    var undo = ev.target.closest('[data-undo]');
    if (cook || putBack) {
      var controls = (cook || putBack).closest('.shortlists-card-controls');
      turn(controls.getAttribute('data-list'), controls.getAttribute('data-url'), !!cook, controls);
      return;
    }
    if (undo) {
      var stored = undo.closest('[data-ghost]').getAttribute('data-ghost');
      // A place held among the cooking is a recipe put back: undo cooks it.
      turn(listId, stored, ghosts[stored].group === 'cooking', undo);
      return;
    }
    if (ev.target.closest('[data-undo-all]') && bulk) {
      lists.restorePicked(bulk.list, bulk.before);
      bulk = null;
      render();
      focusHeading();
      announce('Undone. Cooking ' + V.ofText(lists.get(listId)) + '.');
      return;
    }
    var all = ev.target.closest('[data-cook-all], [data-put-all-back]');
    if (!all) return;
    var on = all.hasAttribute('data-cook-all');
    var list = lists.get(listId);
    var moved = list.items.filter(function (item) { return item.cooking !== on; }).length;
    var before = lists.picked(listId);
    list.items.forEach(function (item) { if (item.cooking !== on) untickLines(listId, item.recipe); });
    lists.setAllCooking(listId, on);
    ghosts = {};
    bulk = { list: listId, before: before,
      text: V.countText(moved) + (on ? ' moved to cooking.' : ' put back in the running.') };
    render();
    var undoAll = body.querySelector('[data-undo-all]');
    if (undoAll) undoAll.focus({ preventScroll: true });
    announce((on ? 'Cooking all of ' : 'Put all back on ') + list.name + '.');
  });

  // --- the counts ------------------------------------------------------------------
  // Only the controls' cells are rewritten as a number is typed: re-rendering
  // the box under the caret loses it.

  function controlsOf(el) {
    var div = el.closest('.shortlists-card-controls');
    return { el: div, id: div.getAttribute('data-list'), stored: div.getAttribute('data-url') };
  }

  function setCount(c, site, n, before) {
    lists.setPortions(c.id, c.stored, n);
    c.el.querySelector('.shortlists-unit').textContent = shop.unitText(site, n);
    c.el.querySelector('[data-step="-1"]').disabled = shop.stepCount(site, n, -1) === n;
    c.el.querySelector('[data-step="1"]').disabled = shop.stepCount(site, n, 1) === n;
    if (n !== before) untickLines(c.id, c.stored);
  }

  body.addEventListener('input', function (ev) {
    var input = ev.target;
    if (!input.classList.contains('shopping-list-portions')) return;
    var c = controlsOf(input);
    var site = input.getAttribute('data-url');
    var before = shop.count(site, lists.portions(c.id, c.stored));
    var n;
    if (shop.isBatch(site)) {
      var typed = Number(input.value);
      n = shop.batchCount(site, input.value, before);
      if (n && !ev.inputType && typed > 1 && typed % 1 !== 0) input.value = String(n);
    } else {
      n = shop.portionCount(input.value);
    }
    if (n) setCount(c, site, n, before);
  });

  // − and +: the box shows the new count, and focus stays on the button
  // unless it has reached its end.
  body.addEventListener('click', function (ev) {
    var step = ev.target.closest('[data-step]');
    if (!step) return;
    var c = controlsOf(step);
    var box = c.el.querySelector('.shopping-list-portions');
    var site = box.getAttribute('data-url');
    var before = shop.count(site, lists.portions(c.id, c.stored));
    var n = shop.stepCount(site, before, Number(step.getAttribute('data-step')));
    if (n === before) return;
    box.value = String(n);
    setCount(c, site, n, before);
    if (step.disabled) box.focus();
  });

  body.addEventListener('change', function (ev) {
    var input = ev.target;
    if (!input.classList.contains('shopping-list-portions')) return;
    var c = controlsOf(input);
    input.value = String(shop.count(input.getAttribute('data-url'), lists.portions(c.id, c.stored)));
  });

  // --- a list's own actions ---------------------------------------------------------

  function focusHeading() {
    var heading = document.getElementById('shortlists-heading');
    if (heading) heading.focus();
  }

  headEl.addEventListener('click', function (ev) {
    if (ev.target.closest('[data-rename]')) {
      renaming = true;
      render();
      var input = document.getElementById('shortlists-rename-name');
      input.focus();
      input.select();
      return;
    }
    if (ev.target.closest('[data-rename-cancel]')) {
      renaming = false;
      render();
      headEl.querySelector('[data-rename]').focus();
      return;
    }
    if (ev.target.closest('[data-delete]')) { openDelete(listId); return; }
    var shareBtn = ev.target.closest('[data-share-list]');
    if (shareBtn) copyLink(shareBtn, share.link(location.origin + overviewUrl, lists.get(listId)));
  });

  headEl.addEventListener('submit', function (ev) {
    var form = ev.target.closest('[data-rename-form]');
    if (!form) return;
    ev.preventDefault();
    var input = form.querySelector('input');
    var outcome = lists.rename(listId, input.value);
    if (outcome.error) {
      form.querySelector('.shortlists-name-problem').textContent =
        problemText(outcome.error, lists.core.cleanName(input.value));
      input.focus();
      return;
    }
    renaming = false;
    render();
    focusHeading();
    announce('Renamed to ' + nameOf(listId) + '.');
  });

  headEl.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && ev.target.closest('[data-rename-form]')) {
      renaming = false;
      render();
      headEl.querySelector('[data-rename]').focus();
    }
  });

  // "share" copies the list's link, and says so; with no clipboard, the link
  // is offered to copy by hand.
  function copyLink(button, link) {
    var said = button.textContent;
    function done() {
      button.textContent = 'copied ✓';
      announce('Link copied.');
      setTimeout(function () { button.textContent = said; }, 1500);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link).then(done, function () { window.prompt('Copy this link:', link); });
    } else {
      window.prompt('Copy this link:', link);
    }
  }

  // --- moving cooking recipes and lists ------------------------------------------------
  // A grip with focus moves its row with the up and down arrows, Home and End.
  // After a move the rows are redrawn, so focus goes back to the moved grip.

  function rowsOf(container) {
    return Array.prototype.slice.call(container.querySelectorAll('[data-reorder-item]'));
  }

  function focusGrip(container, attribute, value) {
    var row = rowsOf(container).filter(function (el) { return el.getAttribute(attribute) === value; })[0];
    if (row) row.querySelector('[data-reorder-grip]').focus();
  }

  function keyTarget(key, at, total) {
    var to = { ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: total - 1 }[key];
    if (to === undefined) return null;
    return Math.max(0, Math.min(total - 1, to));
  }

  function onGripKey(container, move) {
    container.addEventListener('keydown', function (ev) {
      var grip = ev.target.closest('[data-reorder-grip]');
      if (!grip) return;
      var row = grip.closest('[data-reorder-item]');
      var all = rowsOf(container);
      var to = keyTarget(ev.key, all.indexOf(row), all.length);
      if (to === null) return;
      ev.preventDefault();
      if (to !== all.indexOf(row)) move(row, to, true);
    });
  }

  function moveRecipe(row, to, refocus) {
    var stored = row.getAttribute('data-stored');
    var total = rowsOf(body).length;
    lists.moveCooking(listId, stored, to);
    render();
    if (refocus) focusGrip(body, 'data-stored', stored);
    announce(V.movedText(data.title(stored), Math.max(0, Math.min(total - 1, to)), total));
  }

  function moveList(row, to, refocus) {
    var id = row.getAttribute('data-id');
    var total = lists.all().length;
    lists.moveList(id, to);
    render();
    if (refocus) focusGrip(contentsEl, 'data-id', id);
    announce(V.movedText(nameOf(id), Math.max(0, Math.min(total - 1, to)), total));
  }

  onGripKey(body, moveRecipe);
  onGripKey(contentsEl, moveList);

  if (HTF.dragReorder) {
    var dragOptions = { item: '[data-reorder-item]', grip: '[data-reorder-grip]' };
    HTF.dragReorder.attach(body, Object.assign({
      onDrop: function (row, from, to) { moveRecipe(row, to); }
    }, dragOptions));
    HTF.dragReorder.attach(contentsEl, Object.assign({
      onDrop: function (row, from, to) { moveList(row, to); }
    }, dragOptions));
  }

  body.addEventListener('click', function (ev) {
    if (!ev.target.closest('[data-arrange-cooking]')) return;
    arrangingCooking = !arrangingCooking;
    ghosts = {};
    bulk = null;
    render();
    var target = arrangingCooking ? body.querySelector('[data-reorder-grip]') : body.querySelector('[data-arrange-cooking]');
    if (target) target.focus();
    announce(arrangingCooking ? 'Arranging: move a recipe by its handle.' : 'Done arranging.');
  });

  // "arrange" puts a grip on every line of the overview's list; "done" takes
  // them off.
  arrangeBtn.addEventListener('click', function () {
    arranging = !arranging;
    adding = false;
    newProblem.textContent = '';
    renderContents();
    var grip = contentsEl.querySelector('[data-reorder-grip]');
    if (arranging && grip) grip.focus();
    announce(arranging ? 'Arranging: move a list by its handle.' : 'Done arranging.');
  });

  // --- a new list --------------------------------------------------------------------
  // A blank line at the end of the overview's list, typed on directly: Enter
  // makes the list and opens another blank line, so several can be made in a
  // row; Escape, or leaving it empty, takes it away. A refused name says why
  // under the list and keeps the typing.

  function newInput() {
    return contentsEl.querySelector('#shortlists-new-name');
  }

  function stopAdding(refocus) {
    adding = false;
    newProblem.textContent = '';
    renderContents();
    if (refocus) newBtn.focus();
  }

  newBtn.addEventListener('click', function () {
    adding = true;
    renderContents();
    newInput().focus();
  });

  contentsEl.addEventListener('input', function (ev) {
    if (ev.target.id !== 'shortlists-new-name') return;
    ev.target.removeAttribute('aria-invalid');
    newProblem.textContent = '';
  });

  contentsEl.addEventListener('keydown', function (ev) {
    var input = ev.target;
    if (input.id !== 'shortlists-new-name') return;
    if (ev.key === 'Escape') { stopAdding(true); return; }
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    var made = lists.create(input.value);
    if (made.error) {
      input.setAttribute('aria-invalid', 'true');
      newProblem.textContent = problemText(made.error, lists.core.cleanName(input.value));
      return;
    }
    render();
    newInput().focus();
    announce('Made ' + nameOf(made.id) + '.');
  });

  contentsEl.addEventListener('focusout', function (ev) {
    var input = ev.target;
    if (input.id === 'shortlists-new-name' && !input.value.trim()) {
      // After the click that moved focus, so a press on "+ new list" or a
      // link still lands.
      setTimeout(function () { if (adding && !newInput().value.trim() && document.activeElement !== newInput()) stopAdding(false); }, 0);
    }
  });

  // --- sharing and bringing in --------------------------------------------------------
  // Both ways in, the import box and "keep these", go through one preview,
  // which asks about each name already in use: keep both (the default),
  // merge, or leave it out.

  var shareOut = root.querySelector('[data-shortlists-share-out]');
  var exportEl = root.querySelector('[data-shortlists-export]');
  var copyBtn = root.querySelector('[data-shortlists-copy]');
  var importEl = root.querySelector('[data-shortlists-import]');
  var importProblem = root.querySelector('[data-shortlists-import-problem]');
  var previewEl = root.querySelector('[data-shortlists-preview-panel]');
  var pageBase = location.origin + overviewUrl;
  var incoming = null;
  var keeping = false;

  function renderShare() {
    var all = lists.all();
    shareOut.hidden = !all.length;
    exportEl.value = share.block(pageBase, all);
    copyBtn.hidden = !all.length || !(navigator.clipboard && navigator.clipboard.writeText);
  }

  exportEl.addEventListener('focus', function () { exportEl.select(); });

  copyBtn.addEventListener('click', function () {
    navigator.clipboard.writeText(exportEl.value).then(function () {
      copyBtn.textContent = 'copied';
      announce('Copied.');
      setTimeout(function () { copyBtn.textContent = 'copy'; }, 1200);
    }, function () { /* the box is still there to select by hand */ });
  });

  function clashOf(name) {
    var folded = lists.core.cleanName(name || lists.UNNAMED).toLowerCase();
    return lists.all().filter(function (list) { return list.name.toLowerCase() === folded; })[0] || null;
  }

  function choiceHtml(i, value, text, checked) {
    return '<label class="shortlists-preview-choice"><input type="radio" name="shortlists-preview-' + i +
      '" value="' + value + '"' + (checked ? ' checked' : '') + '> ' + esc(text) + '</label>';
  }

  function previewHtml() {
    return '<h2 class="shortlists-preview-title">' + (keeping ? 'Keeping ' : 'Bringing in ') +
      (incoming.length === 1 ? 'one list' : incoming.length + ' lists') + '</h2>' +
      incoming.map(function (list, i) {
        var name = list.name || lists.UNNAMED;
        var clash = clashOf(name);
        var html = '<fieldset class="shortlists-preview-list"><legend>' + esc(name) + ' · ' +
          V.countText(list.items.length) + '</legend>' +
          (list.missing ? '<p class="shortlists-preview-note">' + esc(V.missingText(list.missing)) + '</p>' : '');
        if (!clash) return html + '<p class="shortlists-preview-note">A new list, after yours.</p></fieldset>';
        var words = V.clashChoices(clash.name, lists.freeName(name));
        return html + '<p class="shortlists-preview-note">' + esc(words.question) + '</p>' +
          choiceHtml(i, 'new', words.both, true) + choiceHtml(i, 'merge', words.merge) +
          choiceHtml(i, 'skip', words.skip) + '</fieldset>';
      }).join('') +
      '<p class="shortlists-share-actions">' +
      '<button type="button" class="shortlists-text-button" data-preview-go>keep these</button>' +
      '<button type="button" class="shortlists-text-button" data-preview-cancel>cancel</button></p>';
  }

  function goTo(target) {
    var still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  }

  function openPreview(list, fromShared) {
    incoming = list;
    keeping = fromShared;
    importProblem.textContent = '';
    previewEl.innerHTML = previewHtml();
    previewEl.hidden = false;
    goTo(previewEl);
  }

  function closePreview() {
    incoming = null;
    previewEl.hidden = true;
    previewEl.innerHTML = '';
  }

  root.querySelector('[data-shortlists-preview]').addEventListener('click', function () {
    var read = share.readBlock(importEl.value).map(resolveLink);
    if (!read.length) {
      closePreview();
      importProblem.textContent = 'There is no shortlist link in that. Paste what “Share or back up” gives you.';
      importEl.focus();
      return;
    }
    openPreview(read, false);
  });

  previewEl.addEventListener('click', function (ev) {
    if (ev.target.closest('[data-preview-cancel]')) {
      var back = keeping ? body.querySelector('[data-keep-shared]') : importEl;
      closePreview();
      if (back) back.focus();
      return;
    }
    if (!ev.target.closest('[data-preview-go]')) return;
    var plans = incoming.map(function (list, i) {
      var chosen = previewEl.querySelector('input[name="shortlists-preview-' + i + '"]:checked');
      var clash = clashOf(list.name);
      return { action: chosen ? chosen.value : 'new', name: list.name, into: clash && clash.id, items: list.items };
    });
    var ids = lists.bringIn(plans);
    var kept = keeping;
    closePreview();
    // A kept link goes to the list it made, or back to the overview.
    if (kept) { location.replace(ids.length ? listHref(ids[0]) : overviewUrl); return; }
    importEl.value = '';
    render();
    focusHeading();
    announce(V.broughtText(ids.length, kept));
  });

  body.addEventListener('click', function (ev) {
    if (!shared) return;
    if (ev.target.closest('[data-keep-shared]')) { openPreview([shared], true); return; }
    if (ev.target.closest('[data-drop-shared]')) location.replace(overviewUrl);
  });

  // --- delete, and putting everything back --------------------------------------------
  // Both confirmed in a native <dialog>; a browser without one asks with confirm().

  var deleting = null;

  function remove(id) {
    lists.remove(id);
    location.assign(overviewUrl);
  }

  function openDelete(id) {
    deleting = id;
    if (!dialog || typeof dialog.showModal !== 'function') {
      if (window.confirm('Delete ' + nameOf(id) + '?')) remove(id);
      return;
    }
    dialog.querySelector('[data-shortlists-delete-name]').textContent = nameOf(id);
    dialog.returnValue = '';
    dialog.showModal();
  }

  if (dialog) {
    dialog.addEventListener('close', function () {
      if (dialog.returnValue === 'delete' && deleting) remove(deleting);
      deleting = null;
    });
  }

  function resetAll() {
    lists.setAllCooking(EVERYTHING, false);
    lists.untick(EVERYTHING);
    lists.all().forEach(function (list) { lists.untick(list.id); });
    render();
    focusHeading();
    announce('Everything is back in the running.');
  }

  summaryEl.addEventListener('click', function (ev) {
    if (!ev.target.closest('[data-reset]')) return;
    if (!resetDialog || typeof resetDialog.showModal !== 'function') {
      if (window.confirm('Put everything back?')) resetAll();
      return;
    }
    resetDialog.returnValue = '';
    resetDialog.showModal();
  });

  if (resetDialog) {
    resetDialog.addEventListener('close', function () {
      if (resetDialog.returnValue === 'reset') resetAll();
    });
  }

  // Back from a recipe, which may have changed the lists.
  window.addEventListener('pageshow', function (ev) {
    if (!ev.persisted) return;
    lists.refresh();
    render();
  });

  render();
  root.hidden = false;
})();
