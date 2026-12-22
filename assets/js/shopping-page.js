// shopping-page.js: food/shortlists-shopping.html (#1521). MANUAL §8.9.
// The shopping list for the cook lists: every list's, or one list's at
// `?list=<id>`, with that scope's ticks; or a shared link's (`?shortlist=…`),
// whose ticks last the visit and which keeps nothing until "keep these" takes
// it to the shortlists page to ask. Its words and totals are
// HTF.foodShoppingRows'; this file draws and listens.

(function () {
  'use strict';

  var HTF = window.HTF;
  var root = document.querySelector('[data-shopping-page]');
  if (!HTF || !HTF.lists || !HTF.listsView || !HTF.listsShop || !HTF.listsShare || !root) return;

  var lists = HTF.lists;
  var V = HTF.listsView;
  var esc = HTF.escapeHtml;
  var EVERYTHING = V.EVERYTHING;

  var shoppingEl = root.querySelector('#shopping-list');
  var data = HTF.listsShop(shoppingEl);
  var shop = data.shop;
  var shortlistsUrl = root.getAttribute('data-shortlists-url') || '';
  var crumbsEl = root.querySelector('[data-shopping-crumbs]');
  var summaryEl = root.querySelector('[data-shopping-summary]');
  var aislesEl = shoppingEl.querySelector('.shopping-list-aisles');
  var totalEl = shoppingEl.querySelector('.shopping-list-total');
  var untickBtn = shoppingEl.querySelector('.shopping-list-untick');
  var shareBtn = root.querySelector('[data-shopping-share]');
  var sharedEl = root.querySelector('[data-shopping-shared]');
  var live = root.querySelector('[data-shopping-live]');
  var pageTitle = document.title;
  var share = HTF.listsShare;
  // What is usually in already goes last, under this (_data/food/cupboard.yml).
  var CUPBOARD = 'check the cupboard';

  var fromLink = share.read(location.search);
  var shared = fromLink ? data.resolveLink(fromLink) : null;
  var sharedTicks = [];
  var listId = shared ? '' : ((/[?&]list=([a-z0-9]+)/.exec(location.search) || [])[1] || '');

  function announce(text) {
    live.textContent = '';
    setTimeout(function () { live.textContent = text; }, 50);
  }

  function scope() {
    return listId && lists.get(listId) ? listId : EVERYTHING;
  }

  // The cook lists' rows this build has, at the build's address.
  function rows() {
    var out = [];
    var from = shared ? [{ id: '', items: shared.items }] : lists.all();
    V.cookingRows(from, shared ? '' : scope()).forEach(function (row) {
      var site = data.resolve(row.recipe);
      if (site && shop.has(site)) out.push({ list: row.list, recipe: site, portions: row.portions });
    });
    return out;
  }

  function entries(someRows) {
    var out = [];
    someRows.forEach(function (row) {
      out = out.concat(shop.entries(row.recipe, shop.scale(row.recipe, shop.count(row.recipe, row.portions))));
    });
    return out;
  }

  function ticked() {
    return shared ? sharedTicks : lists.ticked(scope());
  }

  function setTicked(key, on) {
    if (!shared) { lists.setTicked(scope(), key, on); return; }
    sharedTicks = sharedTicks.filter(function (k) { return k !== key; });
    if (on) sharedTicks.push(key);
  }

  function ticks() {
    var on = ticked();
    return {
      box: function (key) {
        return '<input type="checkbox" class="shopping-list-tick" data-key="' + esc(key) + '"' +
          (on.indexOf(key) !== -1 ? ' checked' : '') + '>';
      },
      rowClass: function (key) { return on.indexOf(key) !== -1 ? ' is-ticked' : ''; }
    };
  }

  // Shopping for every list, a breakdown names each recipe's lists.
  function listsOf(someRows) {
    var names = {};
    someRows.forEach(function (row) {
      var list = lists.get(row.list);
      if (!list) return;
      names[row.recipe] = names[row.recipe] || [];
      if (names[row.recipe].indexOf(list.name) === -1) names[row.recipe].push(list.name);
    });
    return function (url) { return names[url] || []; };
  }

  // A line's breakdown stays open through redraws, for this visit only.
  var opened = {};

  // What the page is of: a shared link, one list or every list. `back` is
  // the other view of the same thing, the crumb's link.
  function subject() {
    if (shared) {
      var name = shared.name || lists.UNNAMED;
      return { name: name, crumb: 'shared: ' + name, back: shortlistsUrl + location.search };
    }
    var list = scope() === EVERYTHING ? null : lists.get(listId);
    return list ? { list: list, name: list.name, crumb: list.name, back: V.pageUrl(shortlistsUrl, list.id) } :
      { name: '', crumb: '', back: shortlistsUrl };
  }

  function render() {
    lists.settle(data.lineKeys);
    var it = subject();
    document.title = (it.name ? it.name + ' · ' : '') + pageTitle;
    crumbsEl.innerHTML = '<a class="shortlists-crumb" href="' + esc(shortlistsUrl) + '">shortlists</a>' +
      (it.crumb ? '<span class="shortlists-crumb-sep" aria-hidden="true">/</span>' +
        '<a class="shortlists-crumb" href="' + esc(it.back) + '">' + esc(it.crumb) + '</a>' : '');
    sharedEl.hidden = !shared;
    var some = rows();
    shareBtn.hidden = !!shared || !some.length;
    if (!some.length) {
      summaryEl.innerHTML = 'Nothing on ' + (it.name ? 'the cook list for ' + esc(it.name) : 'a cook list') + ' yet. ' +
        '<a class="shortlists-link" href="' + esc(it.back) + '">Choose from ' + (it.name ? 'the list' : 'the shortlists') + '</a>';
      shoppingEl.hidden = true;
      return;
    }
    summaryEl.textContent = 'for ' + V.countText(some.length) + (it.name ? ' on ' + it.name : '') +
      (shared && shared.missing ? ' · ' + V.missingText(shared.missing) : '');
    var aisles = shop.cupboardLast(shop.build(entries(some)), data.cupboard, CUPBOARD);
    aislesEl.innerHTML = shop.aislesHtml(aisles, ticks(), {
      open: function (key) { return !!opened[key]; },
      listsOf: it.name ? null : listsOf(some)
    });
    var shown = [];
    aisles.forEach(function (aisle) { shown = shown.concat(aisle.items); });
    var sum = shop.total(shown);
    totalEl.textContent = sum ? sum.text : '';
    totalEl.hidden = !sum;
    shoppingEl.hidden = false;
    untickBtn.hidden = !aislesEl.querySelector('.shopping-list-tick:checked');
  }

  aislesEl.addEventListener('click', function (ev) {
    var toggle = ev.target.closest('[data-from-toggle]');
    if (!toggle) return;
    var open = toggle.getAttribute('aria-expanded') !== 'true';
    opened[toggle.getAttribute('data-from-toggle')] = open;
    toggle.setAttribute('aria-expanded', String(open));
    document.getElementById(toggle.getAttribute('aria-controls')).hidden = !open;
  });

  aislesEl.addEventListener('change', function (ev) {
    var box = ev.target;
    if (!box.classList.contains('shopping-list-tick')) return;
    setTicked(box.getAttribute('data-key'), box.checked);
    box.closest('li').classList.toggle('is-ticked', box.checked);
    untickBtn.hidden = !aislesEl.querySelector('.shopping-list-tick:checked');
  });

  untickBtn.addEventListener('click', function () {
    if (shared) sharedTicks = [];
    else lists.untick(scope());
    render();
    var first = aislesEl.querySelector('.shopping-list-tick');
    if (first) first.focus();
  });

  // "share" copies a link to this page: one list's, or every cook-list
  // recipe as one list.
  shareBtn.addEventListener('click', function () {
    var it = subject();
    var base = location.origin + location.pathname;
    var link = it.list ? share.link(base, it.list) :
      share.link(base, share.cookList(rows().map(function (row) {
        return { recipe: row.recipe, portions: shop.count(row.recipe, row.portions), made: lists.hasMoved(row.recipe) };
      }), 'cook lists'));
    HTF.listsShop.copy(shareBtn, link, announce);
  });

  // "keep these" asks on the shortlists page, which brings lists in;
  // "not now" goes to the reader's own shortlists.
  sharedEl.addEventListener('click', function (ev) {
    if (ev.target.closest('[data-keep-shared]')) location.assign(shortlistsUrl + location.search + '&keep=1');
    else if (ev.target.closest('[data-drop-shared]')) location.replace(shortlistsUrl);
  });

  // Back from a list or a recipe, which may have changed a cook list.
  window.addEventListener('pageshow', function (ev) {
    if (!ev.persisted) return;
    lists.refresh();
    render();
  });

  render();
  root.hidden = false;
})();
