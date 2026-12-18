// shortlists-page.js: the DOM of food/shortlists.html (#1521). MANUAL §8.9.
// The lists are HTF.lists, the words HTF.listsView, the recipes and their
// shopping lines HTF.listsShop, and links HTF.listsShare: this file draws
// and listens.
//
// The address decides the page: the overview (every list and its cook
// list), a list's own page at `?list=<id>` (ticking recipes onto its cook
// list), or a shared link's `?shortlist=…`, which keeps nothing until asked
// (`&keep=1`, from the shopping page's "keep these", asks at once). The
// shopping list is its own page, food/shortlists-shopping.html.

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
  var resetRow = root.querySelector('[data-shortlists-reset-row]');
  var live = root.querySelector('[data-shortlists-live]');
  var pageTitle = document.title;

  var renaming = false;
  var adding = false;
  var arranging = false;      // the overview's lists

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

  // --- which page --------------------------------------------------------------

  var share = HTF.listsShare;
  var resolveLink = data.resolveLink;
  var sharedQuery = location.search.replace(/[?&]keep=1(?=&|$)/, '').replace(/^&/, '?');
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

  // A list's page moves nothing between lists, so a card loses the row's
  // button: a recipe's own page does that.
  function cardFor(siteUrl) {
    var card = cards[siteUrl];
    if (card && card.ownerDocument !== document) {
      card = cards[siteUrl] = document.importNode(card, true);
      card.removeAttribute('data-url');
      card.setAttribute('data-card', siteUrl);
      var btn = card.querySelector('.btn-shortlist');
      if (btn) btn.remove();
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

  // The unit after − n +: "portions", "batches of 28". The card names the
  // recipe, so a trailing "of" that led into its name goes.
  function unitWords(site, n) {
    return shop.unitText(site, n).replace(/\s+of$/, '');
  }

  // The tick at a card's left: on the cook list or not.
  function cookBoxHtml(item, name) {
    return '<label class="shortlists-cook-box"><input type="checkbox" class="shortlists-cook-input" data-cook-box' +
      (item.cooking ? ' checked' : '') + ' aria-label="' + esc('cook ' + name) + '">' +
      '<span class="shortlists-cook-word">cook</span></label>';
  }

  // A card's right-hand column: "remove", then − n + and its unit, which the
  // stylesheet shows only on the cook list and which always hold their place.
  function controlsHtml(item, site, id, listName) {
    var name = data.titles[site];
    var n = shop.count(site, item.portions);
    var count = shop.boxHtml(site, n) ? stepperHtml(site, n, item.recipe, id) +
      '<span class="shortlists-unit">' + esc(unitWords(site, n)) + '</span>' : '';
    return '<button type="button" class="shortlists-text-button shortlists-remove-card" data-remove aria-label="' +
      esc('remove ' + name + ' from ' + listName) + '">remove</button>' +
      '<span class="shortlists-portions">' + count + '</span>';
  }

  // `id` and `listName` are the list's; a shared link's cards have neither,
  // and no controls.
  function placeCard(slot, item, site, id, listName) {
    var card = cardFor(site);
    if (!card) return;
    ['.shortlists-card-controls', '.shortlists-cook-box'].forEach(function (selector) {
      var old = card.querySelector(selector);
      if (old) old.remove();
    });
    card.setAttribute('data-stored', item.recipe);
    card.classList.toggle('is-cook', !!item.cooking);
    // From a list's page the recipe opens as that list's: its portions, its cook list.
    var title = card.querySelector('.recipe-title-link');
    if (title) {
      if (!title.hasAttribute('data-href')) title.setAttribute('data-href', title.getAttribute('href'));
      title.setAttribute('href', id ? V.listUrl(title.getAttribute('data-href'), id) : title.getAttribute('data-href'));
    }
    if (id) {
      card.insertAdjacentHTML('afterbegin', cookBoxHtml(item, data.titles[site]));
      var div = document.createElement('div');
      div.className = 'shortlists-card-controls';
      div.setAttribute('data-list', id);
      div.setAttribute('data-url', item.recipe);
      div.innerHTML = controlsHtml(item, site, id, listName);
      card.appendChild(div);
    }
    slot.appendChild(card);
  }

  // --- a removed card leaves its place held -------------------------------------------
  // Until the page is left, a slot of the card's height holds its place, with
  // "undo". Each slot remembers what followed it, so slots and cards keep
  // their order however many are removed or put back.

  var removed = [];   // in the order removed

  function slotHtml(r) {
    return '<li class="shortlists-ghost" data-ghost="' + esc(r.stored) + '" style="min-height:' + r.height + 'px">' +
      '<span class="shortlists-ghost-text"><span class="shortlists-ghost-title">' + esc(r.title) +
      '</span> removed from ' + esc(r.list) + '</span><span class="shortlists-ghost-undo">' +
      '<span aria-hidden="true">·</span><button type="button" class="shortlists-text-button" data-undo aria-label="' +
      esc('undo: put ' + r.title + ' back on ' + r.list) + '">undo</button></span></li>';
  }

  function entryKey(entry) {
    return entry.item ? entry.item.recipe : entry.slot.stored;
  }

  // The list's items, with each removed one's slot back in its place.
  function sequence(list) {
    var seq = list.items.map(function (item) { return { item: item }; });
    var present = list.items.map(function (item) { return item.recipe; });
    removed.slice().reverse().forEach(function (r) {
      if (r.id !== list.id || present.indexOf(r.stored) !== -1) return;
      var at = indexIn(seq, r.before);
      seq.splice(at === -1 ? seq.length : at, 0, { slot: r });
    });
    return seq;
  }

  function indexIn(seq, key) {
    for (var i = 0; i < seq.length; i += 1) {
      if (entryKey(seq[i]) === key) return i;
    }
    return -1;
  }

  // --- the heading -----------------------------------------------------------------

  function markedName(name) {
    return '<span class="shortlists-marked">' + esc(name) + '</span>';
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
      'aria-label="every list" data-crumb-more></button>' +
      '<ul class="shortlists-menu" id="shortlists-menu" hidden>' +
      lists.all().map(function (list) {
        return '<li><a href="' + esc(listHref(list.id)) + '"' +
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

  // --- the overview: every list, and what is on its cook list ----------------------------

  function cookListNamesHtml(list) {
    var names = list.items.filter(function (item) { return item.cooking; }).map(function (item) {
      var site = data.resolve(item.recipe);
      var title = data.title(item.recipe);
      return '<li>' + (site ? '<a href="' + esc(V.listUrl(data.hrefs[site], list.id)) + '">' + esc(title) + '</a>' : esc(title)) + '</li>';
    });
    return names.length ? '<ul class="shortlists-line-cooking">' + names.join('') + '</ul>' : '';
  }

  function lineHtml(list) {
    var picked = list.items.some(function (item) { return item.cooking; });
    return '<li class="shortlists-line' + (picked ? '' : ' shortlists-line--quiet') +
      '" data-id="' + esc(list.id) + '"' + (arranging ? ' data-reorder-item' : '') + '>' +
      (arranging ? gripHtml(list.name) : '<span></span>') +
      '<a class="shortlists-line-name" href="' + esc(listHref(list.id)) + '">' + esc(list.name) + '</a>' +
      '<span class="shortlists-line-count">' + V.ofText(list) + '</span>' +
      (arranging ? '' : cookListNamesHtml(list)) + '</li>';
  }

  // The blank line "+ new list" adds, typed on directly.
  function newLineHtml() {
    return '<li class="shortlists-line shortlists-line--new"><span></span>' +
      '<span class="shortlists-line-name">' +
      '<label class="visually-hidden" for="shortlists-new-name">Name the new list, then press Enter</label>' +
      '<input type="text" id="shortlists-new-name" class="shortlists-new-input" maxlength="' + lists.NAME_MAX +
      '" placeholder="new list name" autocomplete="off" spellcheck="false" enterkeyhint="done" ' +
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
    headEl.innerHTML = headingHtml('', markedName('shortlists'));
    var n = cookingCount(EVERYTHING);
    summaryEl.innerHTML = !all.length ? '' : n ?
      '<a class="shortlists-shopping-link" href="' + esc(shoppingUrl) + '">' + esc(V.shoppingLinkText(n)) + ' →</a>' :
      'Nothing on a cook list yet. Open a list to choose.';
    summaryEl.hidden = !all.length;
    overviewEl.hidden = false;
    renderContents();
    body.innerHTML = all.length ? '' : '<p class="shortlists-empty">No shortlists yet. Start one with “+ new list”.</p>';
    pagerEl.hidden = true;
    shareEl.hidden = false;
    resetRow.hidden = !n;
    renderShare();
  }

  // --- a list's page: its recipes, ticked onto the cook list in place ------------------

  // The link is always there, unseen with nothing ticked, so the line's
  // height never changes and the cards under it never move.
  function summaryHtml(list) {
    var n = list.items.filter(function (item) { return item.cooking; }).length;
    return 'cook list: ' + esc(V.ofText(list)) +
      '<span class="shortlists-summary-more' + (n ? '' : ' is-unseen') + '"> · <a class="shortlists-shopping-link" href="' +
      esc(V.shoppingUrl(shoppingUrl, list.id)) + '">shopping list →</a></span>';
  }

  function renderList(list) {
    document.title = list.name + ' · ' + pageTitle;
    crumbsEl.innerHTML = crumbsHtml(list.name, list.id);
    crumbsEl.hidden = false;
    headEl.innerHTML = headingHtml('', markedName(list.name)) +
      '<span class="shortlists-actions">' +
      '<button type="button" class="shortlists-text-button" data-rename aria-label="rename ' + esc(list.name) + '">rename</button>' +
      '<button type="button" class="shortlists-text-button" data-delete aria-label="delete ' + esc(list.name) + '">delete</button>' +
      '<button type="button" class="shortlists-text-button" data-share-list aria-label="copy a link to ' + esc(list.name) + '">share</button>' +
      '</span>' + (renaming ? renameFormHtml(list) : '');
    summaryEl.innerHTML = summaryHtml(list);
    summaryEl.hidden = !list.items.length;
    overviewEl.hidden = true;
    var seq = sequence(list);
    if (!seq.length) {
      body.innerHTML = '<p class="shortlists-empty">Nothing on ' + esc(list.name) + ' yet.</p>' +
        '<p class="shortlists-browse"><a class="shortlists-link" href="' +
        esc(V.intoUrl(indexUrl, list.id)) + '">Browse recipes to fill it</a></p>';
    } else {
      body.innerHTML = '<ul class="recipe-list recipe-related shortlists-cards" data-group="list"></ul>' +
        '<ul class="shortlists-absent" data-absent></ul>';
      var slot = body.querySelector('[data-group="list"]');
      var absent = body.querySelector('[data-absent]');
      seq.forEach(function (entry) {
        if (entry.slot) { slot.insertAdjacentHTML('beforeend', slotHtml(entry.slot)); return; }
        var site = data.resolve(entry.item.recipe);
        if (site && cards[site]) placeCard(slot, entry.item, site, list.id, list.name);
        else absent.insertAdjacentHTML('beforeend', '<li>' + esc(data.title(entry.item.recipe)) +
          ' <span class="shopping-list-yield-missing">is not on this build of the site</span></li>');
      });
    }
    var near = V.neighbours(lists.all(), list.id);
    pagerEl.innerHTML = (near.previous ? '<a class="shortlists-pager-link" rel="prev" href="' + esc(listHref(near.previous.id)) +
      '">← ' + esc(near.previous.name) + '</a>' : '<span></span>') +
      (near.next ? '<a class="shortlists-pager-link shortlists-pager-link--next" rel="next" href="' +
        esc(listHref(near.next.id)) + '">' + esc(near.next.name) + ' →</a>' : '');
    pagerEl.hidden = !near.previous && !near.next;
    shareEl.hidden = true;
    resetRow.hidden = true;
  }

  function renderShared() {
    document.title = sharedName() + ' · ' + pageTitle;
    crumbsEl.innerHTML = crumbsHtml('shared: ' + sharedName(), '');
    crumbsEl.hidden = false;
    headEl.innerHTML = headingHtml('', markedName(sharedName()));
    summaryEl.innerHTML = 'cook list: ' + esc(V.ofText(shared)) + ' · <a class="shortlists-shopping-link" href="' +
      esc(shoppingUrl + sharedQuery) + '">shopping list →</a>';
    summaryEl.hidden = false;
    overviewEl.hidden = true;
    body.innerHTML = '<p class="shortlists-shared-note">Sent as a link. Nothing is saved until “keep these”.</p>' +
      '<p class="shortlists-shared-actions">' +
      '<button type="button" class="shortlists-text-button" data-keep-shared>keep these</button>' +
      '<button type="button" class="shortlists-text-button" data-drop-shared>not now</button></p>' +
      (shared.missing ? '<p class="shortlists-count">' + esc(V.missingText(shared.missing)) + '</p>' : '') +
      '<ul class="recipe-list recipe-related shortlists-cards" data-group="shared"></ul>';
    var slot = body.querySelector('[data-group="shared"]');
    shared.items.forEach(function (item) { placeCard(slot, item, item.recipe, '', ''); });
    pagerEl.hidden = true;
    shareEl.hidden = true;
    resetRow.hidden = true;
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


  // --- the cook list, and removing ----------------------------------------------------
  // A tick changes its card in place, so nothing on the page moves. A change
  // makes a new shop for the recipe's lines, on its list and overall.

  function untickLines(id, stored) {
    var keys = data.lineKeys(stored);
    lists.untick(id, keys);
    lists.untick(EVERYTHING, keys);
  }

  function cssString(text) {
    return String(text).replace(/["\\]/g, '\\$&');
  }

  body.addEventListener('change', function (ev) {
    var box = ev.target;
    if (!box.hasAttribute('data-cook-box')) return;
    var card = box.closest('li[data-stored]');
    var stored = card.getAttribute('data-stored');
    lists.setCooking(listId, stored, box.checked);
    untickLines(listId, stored);
    card.classList.toggle('is-cook', box.checked);
    var list = lists.get(listId);
    summaryEl.innerHTML = summaryHtml(list);
    announce(data.title(stored) + (box.checked ? ': on the cook list. ' : ': off the cook list. ') +
      'Cook list: ' + V.ofText(list) + '.');
  });

  // The page redraws around the change and scrolls by what it moved, so the
  // slot or card is where the tap was.
  function holdStill(selector, top) {
    var el = body.querySelector(selector);
    if (el) window.scrollBy(0, el.getBoundingClientRect().top - top);
    return el;
  }

  function removeCard(button) {
    var card = button.closest('li[data-stored]');
    var stored = card.getAttribute('data-stored');
    var list = lists.get(listId);
    var seq = sequence(list);
    var at = indexIn(seq, stored);
    var item = seq[at].item;
    var top = card.getBoundingClientRect().top;
    removed.push({ id: list.id, list: list.name, stored: stored, item: item, height: card.offsetHeight,
      title: data.title(stored), before: seq[at + 1] ? entryKey(seq[at + 1]) : null });
    lists.setMember(list.id, stored, false);
    if (item.cooking) untickLines(list.id, stored);
    render();
    var held = holdStill('[data-ghost="' + cssString(stored) + '"]', top);
    if (held) held.querySelector('[data-undo]').focus({ preventScroll: true });
    announce(data.title(stored) + ' removed from ' + list.name + '.');
  }

  // Back in front of the first recipe after its slot that is still on the list.
  function undoRemove(button) {
    var held = button.closest('[data-ghost]');
    var stored = held.getAttribute('data-ghost');
    var r = removed.filter(function (x) { return x.id === listId && x.stored === stored; })[0];
    if (!r) return;
    var seq = sequence(lists.get(listId));
    var before = null;
    for (var i = indexIn(seq, stored) + 1; i < seq.length && !before; i += 1) {
      if (seq[i].item) before = seq[i].item.recipe;
    }
    var top = held.getBoundingClientRect().top;
    removed.splice(removed.indexOf(r), 1);
    lists.insertBefore(listId, r.item, before);
    render();
    var card = holdStill('[data-stored="' + cssString(stored) + '"]', top);
    if (card) card.querySelector('[data-cook-box]').focus({ preventScroll: true });
    announce(r.title + ' back on ' + r.list + '.');
  }

  body.addEventListener('click', function (ev) {
    var removeBtn = ev.target.closest('[data-remove]');
    if (removeBtn) { removeCard(removeBtn); return; }
    var undo = ev.target.closest('[data-undo]');
    if (undo) undoRemove(undo);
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
    c.el.querySelector('.shortlists-unit').textContent = unitWords(site, n);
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
    if (shareBtn) HTF.listsShop.copy(shareBtn, share.link(location.origin + overviewUrl, lists.get(listId)), announce);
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

  // --- moving lists ------------------------------------------------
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

  function moveList(row, to, refocus) {
    var id = row.getAttribute('data-id');
    var total = lists.all().length;
    lists.moveList(id, to);
    render();
    if (refocus) focusGrip(contentsEl, 'data-id', id);
    announce(V.movedText(nameOf(id), Math.max(0, Math.min(total - 1, to)), total));
  }

  onGripKey(contentsEl, moveList);

  if (HTF.dragReorder) {
    var dragOptions = { item: '[data-reorder-item]', grip: '[data-reorder-grip]' };
    HTF.dragReorder.attach(contentsEl, Object.assign({
      onDrop: function (row, from, to) { moveList(row, to); }
    }, dragOptions));
  }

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
  var linksBtn = root.querySelector('[data-shortlists-show-links]');
  var linksEl = root.querySelector('[data-shortlists-links]');
  var canCopy = !!(navigator.clipboard && navigator.clipboard.writeText);
  var importEl = root.querySelector('[data-shortlists-import]');
  var importProblem = root.querySelector('[data-shortlists-import-problem]');
  var previewEl = root.querySelector('[data-shortlists-preview-panel]');
  var pageBase = location.origin + overviewUrl;
  var incoming = null;
  var keeping = false;

  // "copy all" copies the block; the links themselves are behind "show
  // links", and shown from the start where nothing can be copied.
  function renderShare() {
    var all = lists.all();
    shareOut.hidden = !all.length;
    exportEl.value = share.block(pageBase, all);
    copyBtn.hidden = !canCopy;
    linksBtn.hidden = !canCopy;
    if (!canCopy) linksEl.hidden = false;
  }

  linksBtn.addEventListener('click', function () {
    var open = linksEl.hidden;
    linksEl.hidden = !open;
    linksBtn.setAttribute('aria-expanded', String(open));
    linksBtn.textContent = open ? 'hide links' : 'show links';
  });

  exportEl.addEventListener('focus', function () { exportEl.select(); });

  copyBtn.addEventListener('click', function () {
    navigator.clipboard.writeText(exportEl.value).then(function () {
      copyBtn.textContent = 'copied \u2713';
      announce('Every list copied.');
      setTimeout(function () { copyBtn.textContent = 'copy all'; }, 1500);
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
        if (!clash) return html + '<p class="shortlists-preview-note">A new list, at the end.</p></fieldset>';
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
      importProblem.textContent = 'There is no shortlist link in that. Paste a link or a block from “share or back up”.';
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
    announce('Every recipe is back in the running.');
  }

  resetRow.addEventListener('click', function (ev) {
    if (!ev.target.closest('[data-reset]')) return;
    var question = V.resetQuestion(cookingCount(EVERYTHING));
    if (!resetDialog || typeof resetDialog.showModal !== 'function') {
      if (window.confirm(question + ' Shortlists and portions stay as they are.')) resetAll();
      return;
    }
    resetDialog.querySelector('[data-shortlists-reset-question]').textContent = question;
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
  if (shared && sharedQuery !== location.search) {
    if (window.history && history.replaceState) history.replaceState(null, '', overviewUrl + sharedQuery);
    openPreview([shared], true);
  }
})();
