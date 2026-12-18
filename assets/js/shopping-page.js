// shopping-page.js: food/shortlists-shopping.html (#1521). MANUAL §8.9.
// The shopping list for the cook lists: every list's, or one list's at
// `?list=<id>`, with that scope's ticks. Its words and totals are
// HTF.foodShoppingRows'; this file draws and listens.

(function () {
  'use strict';

  var HTF = window.HTF;
  var root = document.querySelector('[data-shopping-page]');
  if (!HTF || !HTF.lists || !HTF.listsView || !HTF.listsShop || !root) return;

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
  var pageTitle = document.title;

  var listId = (/[?&]list=([a-z0-9]+)/.exec(location.search) || [])[1] || '';

  function scope() {
    return listId && lists.get(listId) ? listId : EVERYTHING;
  }

  // The cook lists' rows this build has, at the build's address.
  function rows() {
    var out = [];
    V.cookingRows(lists.all(), scope()).forEach(function (row) {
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

  function ticks() {
    var on = lists.ticked(scope());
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

  function render() {
    var list = scope() === EVERYTHING ? null : lists.get(listId);
    var back = list ? V.pageUrl(shortlistsUrl, list.id) : shortlistsUrl;
    document.title = (list ? list.name + ' · ' : '') + pageTitle;
    crumbsEl.innerHTML = '<a class="shortlists-crumb" href="' + esc(shortlistsUrl) + '">shortlists</a>' +
      (list ? '<span class="shortlists-crumb-sep" aria-hidden="true">/</span>' +
        '<a class="shortlists-crumb" href="' + esc(back) + '">' + esc(list.name) + '</a>' : '');
    var some = rows();
    if (!some.length) {
      summaryEl.innerHTML = 'Nothing on ' + (list ? esc(list.name) + '\u2019s cook list' : 'a cook list') + ' yet. ' +
        '<a class="shortlists-link" href="' + esc(back) + '">Choose from ' + (list ? 'the list' : 'the shortlists') + '</a>';
      shoppingEl.hidden = true;
      return;
    }
    summaryEl.textContent = 'for ' + V.countText(some.length) + (list ? ' on ' + list.name : '');
    var aisles = shop.build(entries(some));
    aislesEl.innerHTML = shop.aislesHtml(aisles, ticks(), {
      open: function (key) { return !!opened[key]; },
      listsOf: list ? null : listsOf(some)
    });
    var shown = [];
    aisles.forEach(function (aisle) { shown = shown.concat(aisle.items); });
    var sum = shop.total(shown);
    totalEl.textContent = '';
    if (sum) HTF.shoppingList.drawTotal(totalEl, sum.text, sum.sum);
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
    lists.setTicked(scope(), box.getAttribute('data-key'), box.checked);
    box.closest('li').classList.toggle('is-ticked', box.checked);
    untickBtn.hidden = !aislesEl.querySelector('.shopping-list-tick:checked');
  });

  untickBtn.addEventListener('click', function () {
    lists.untick(scope());
    render();
    var first = aislesEl.querySelector('.shopping-list-tick');
    if (first) first.focus();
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
