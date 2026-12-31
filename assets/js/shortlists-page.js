// shortlists-page.js: food/shortlists.html (#1603). MANUAL §8.9.
// Lists on the left, the open list in the middle, the menu card on the
// right; "shopping list" on the card swaps the middle for what the menu
// buys (`#shopping`). The lists are HTF.lists, the words HTF.listsView's,
// the sums HTF.listsShop's. Each part is redrawn whole from the store after
// every change, and focus goes back to the control that had it (`data-fk`).
// A link from before this page, `?shortlist=slug,slug`, is shown and kept
// only on "keep these".

(function () {
  'use strict';

  var HTF = window.HTF;
  var root = document.querySelector('[data-shortlists]');
  if (!HTF || !HTF.lists || !HTF.listsView || !HTF.listsShop || !HTF.listsShare || !root) return;

  var lists = HTF.lists;
  var V = HTF.listsView;
  var esc = HTF.escapeHtml;
  var site = HTF.listsShop(root);
  var shop = site.shop;

  var railEl = root.querySelector('[data-shortlists-rail]');
  var mainEl = root.querySelector('[data-shortlists-main]');
  var sideEl = root.querySelector('[data-shortlists-side]');
  var liveEl = root.querySelector('[data-shortlists-live]');
  var indexUrl = root.getAttribute('data-index-url') || '';
  var menuUrl = root.getAttribute('data-menu-url') || '';
  var pageUrl = location.origin + location.pathname;
  var CUPBOARD = 'check the cupboard';
  var SEP = '<span class="page-print-sep" aria-hidden="true">·</span>';
  var ARROW = '<span aria-hidden="true">&nbsp;→</span>';
  var shareIcon = root.querySelector('template[data-icon="share"]');
  var SHARE = shareIcon ? shareIcon.innerHTML : '';

  // What is being typed, asked, moved or sent: this visit's, never stored.
  var ui = { edit: '', confirm: false, move: null, problem: '', said: '', share: null };

  function announce(text) {
    liveEl.textContent = '';
    setTimeout(function () { liveEl.textContent = text; }, 50);
  }

  function attrs(map) {
    return Object.keys(map).map(function (key) { return ' ' + key + '="' + esc(map[key]) + '"'; }).join('');
  }

  // A button of the page, in the link's pink: `act` is what it does, the
  // rest its `data-` values.
  function act(name, data, label, more) {
    var map = { 'data-act': name };
    var fk = name;
    Object.keys(data || {}).forEach(function (key) { map['data-' + key] = data[key]; fk += '|' + data[key]; });
    map['data-fk'] = fk;
    return '<button type="button" class="quiet-action quiet-action--pink"' + attrs(map) +
      (more || '') + '>' + label + '</button>';
  }

  // --- a link from before this page ------------------------------------------

  var fromLink = HTF.listsShare.read(location.search);
  var shared = null;
  if (fromLink && fromLink.items.length) {
    shared = {
      name: fromLink.name || lists.FIRST_LIST,
      on_menu: true,
      recipes: fromLink.items.map(function (item) {
        // A number the link does not mark is from before a recipe's move.
        var n = item.portions && !item.made ? lists.inBatches(item.slug, item.portions) : item.portions;
        // A link that says nothing of ticks is one list that was all for cooking.
        var recipe = { slug: item.slug, title: site.title(item.slug), cook: fromLink.ticks ? item.cooking : true };
        if (n > 0) recipe.portions = n;
        return recipe;
      })
    };
  }
  var sharedTicks = [];

  // --- what is open ----------------------------------------------------------

  function view() {
    if (shared) return 'shared';
    return location.hash === '#shopping' ? 'shop' : 'list';
  }

  function openList() {
    var all = lists.all();
    var wanted = lists.aside.open().toLowerCase();
    var found = all.filter(function (list) { return list.name.toLowerCase() === wanted; })[0];
    return found || all[0] || null;
  }

  function setOpen(name) {
    lists.aside.setOpen(name);
    ui.edit = '';
    ui.confirm = false;
    ui.move = null;
    ui.problem = '';
    ui.share = null;
    if (view() === 'shop') {
      history.pushState(null, '', location.pathname + location.search);
    }
  }

  // --- sums ------------------------------------------------------------------

  // Every recipe the menu cooks, as { list, slug, portions }.
  function menuItems(all) {
    var out = [];
    V.courses(all, site.known).forEach(function (course) {
      course.recipes.forEach(function (r) { out.push({ list: course.name, slug: r.slug, portions: r.portions }); });
    });
    return out;
  }

  function aislesFor(items) {
    return shop.cupboardLast(shop.build(site.entries(items)), site.cupboard, CUPBOARD);
  }

  // One price: the middle of its range, or "from" what is known.
  function money(sum) {
    if (!sum) return '';
    if (sum.partial) return 'from £' + Number(sum.min).toFixed(2);
    return '£' + ((Number(sum.min) + Number(sum.max)) / 2).toFixed(2);
  }

  function costsOn() {
    return site.hasCosts && lists.aside.costs();
  }

  function costsButton() {
    if (!site.hasCosts) return '';
    var on = lists.aside.costs();
    return act('costs', {}, on ? 'hide costs' : 'show costs', ' aria-pressed="' + on + '"');
  }

  // "£1.80 a portion": one of what the recipe makes, whatever its count (#1458).
  function eachText(slug) {
    var each = site.each(slug);
    return each ? money(each) + ' ' + each.of : '';
  }

  function priceHtml(slug) {
    if (!costsOn()) return '';
    var text = eachText(slug);
    return text ? '<span class="shopping-list-price">' + esc(text) + '</span>' : '';
  }

  // --- small builders --------------------------------------------------------

  function newListForm(id, extra) {
    return '<form class="shortlists-new"' + (extra || '') + ' data-form="new">' +
      '<label class="visually-hidden" for="shortlists-new-' + id + '">name a new list</label>' +
      '<input type="text" id="shortlists-new-' + id + '" class="shortlists-name-input" maxlength="' + lists.NAME_MAX +
      '" placeholder="name a new list" autocomplete="off" data-fk="new|' + id + '">' +
      '<button type="submit" class="quiet-action quiet-action--pink">add</button></form>' +
      '<p class="shortlists-name-problem" role="status" hidden></p>';
  }

  function tickBox(word, map, checked, label, hide) {
    return '<label class="shortlists-tick"' + (hide ? ' style="visibility:hidden"' : '') + '>' +
      '<input type="checkbox"' + attrs(map) + (checked ? ' checked' : '') + (hide ? ' disabled' : '') +
      ' aria-label="' + esc(label) + '">' + word + '</label>';
  }

  // The page's one title, in the recipe page's lettering. While a name is
  // being typed over it stays for a screen reader only. `rename` makes the
  // name the button that starts the typing.
  function titleHtml(text, more, unseen, rename) {
    var name = '<span class="recipe-title-text" data-last-line-rule="skip" data-title>' + esc(text) + '</span>';
    return '<div class="recipe-title shortlists-title' + (unseen ? ' visually-hidden' : '') + '"><h1 class="recipe-main-title"' +
      (more || '') + '>' + (rename ? '<button type="button" class="shortlists-title-name" data-act="rename" data-fk="rename" ' +
        'title="rename">' + name + '</button>' : name) + '</h1></div>';
  }

  function fact(text) {
    return '<span class="shortlists-fact">' + esc(text) + '</span>';
  }

  function browseLink() {
    return '<a class="shortlists-link" href="' + esc(indexUrl) + '">browse recipes</a>';
  }

  // --- the lists, on the left ------------------------------------------------

  function railHtml() {
    var open = view() === 'list' ? openList() : null;
    var rows = lists.all().map(function (list) {
      var name = list.name;
      return '<li data-reorder-item data-list="' + esc(name) + '"' + (open && open.name === name ? ' class="is-open"' : '') + '>' +
        '<button type="button" class="reorder-grip" data-fk="grip|' + esc(name) + '" aria-describedby="shortlists-move-help" ' +
        'aria-label="' + esc('move ' + name + ': drag, or use the arrow keys') + '"></button>' +
        '<button type="button" class="shortlists-list-link" data-act="open" data-list="' + esc(name) + '" data-fk="open|' + esc(name) + '"' +
        (open && open.name === name ? ' aria-current="true"' : '') + '>' +
        '<span class="shortlists-list-name">' + esc(name) + '</span>' +
        '<span class="shortlists-list-meta shortlists-fact">' + esc(V.railText(list, site.known)) + '</span></button>' +
        tickBox('', { 'data-chg': 'on-menu', 'data-list': name, 'data-fk': 'menu|' + name }, list.on_menu,
          'put ' + name + ' on the menu') + '</li>';
    }).join('');
    // The two columns' headings, said by each row's own labels.
    return (rows ? '<p class="shortlists-rail-head shortlists-label" aria-hidden="true"><span>list</span><span>menu</span></p>' : '') +
      '<ol class="shortlists-lists" data-sort="lists">' + rows + '</ol>' + newListForm('rail');
  }

  // --- the open list, in the middle ------------------------------------------

  // The list as one link, in a box to copy it from: ui.share.said is how the
  // copying went.
  function shareHtml(list) {
    if (!ui.share) return '';
    return '<div class="shortlists-share-panel"><input type="text" readonly class="shortlist-share-link" data-share-link ' +
      'aria-label="' + esc('a link to ' + list.name) + '" value="' + esc(HTF.listsShare.listLink(pageUrl, list)) + '">' +
      '<p class="shortlists-fact' + (ui.share.said === 'copied' ? ' is-copied' : '') + '" role="status">' +
      esc(ui.share.said === 'copied' ? 'link copied' : ui.share.said === 'refused' ? 'Copying was refused here: select the link and copy it.'
        : 'Select the link and copy it.') + '</p></div>';
  }

  function headHtml(list) {
    var sendable = V.kept(list).length > 0;
    var name = ui.edit === 'list'
      ? titleHtml(list.name, '', true) +
        '<form class="shortlists-new" data-form="rename"><label class="visually-hidden" for="shortlists-rename">list name</label>' +
        '<input type="text" id="shortlists-rename" class="shortlists-name-input" data-edit maxlength="' +
        lists.NAME_MAX + '" value="' + esc(list.name) + '" autocomplete="off"></form>'
      : '<div class="shortlists-title-row">' + titleHtml(list.name, '', false, true) +
        (sendable ? '<button type="button" class="shortlists-share" data-act="share" data-fk="share-list" aria-expanded="' + !!ui.share +
          '" aria-label="' + esc('copy a link to ' + list.name) + '">' + SHARE + '</button>' : '') + '</div>' +
        (sendable ? shareHtml(list) : '');
    var problem = ui.problem ? '<p class="shortlists-name-problem" role="status">' + esc(ui.problem) + '</p>' : '';
    var moving = !!ui.move;
    var costs = costsButton();
    return '<div class="shortlists-head">' + name + problem +
      '<div class="shortlists-count-row"><p class="shortlists-count shortlists-fact">' + esc(V.countText(list, site.known)) + '</p>' +
      '<p class="shortlists-acts">' + act('move', {}, moving ? 'done moving' : 'move recipes', ' aria-pressed="' + moving + '"') +
      (costs ? SEP + costs : '') + '</p></div>' + (moving ? moveBarHtml(list) : '') + '</div>';
  }

  // Under the list: clearing what is crossed out, and deleting the list,
  // which asks first.
  function footHtml(list) {
    var outs = V.crossed(list).length;
    return (ui.confirm
      ? '<div class="shortlists-confirm" role="alertdialog" aria-label="delete list"><span>' + esc(V.deleteQuestion(list)) +
        '</span><span class="shortlists-acts">' + act('delete-yes', {}, 'delete') + SEP + act('delete-no', {}, 'keep') + '</span></div>'
      : '') + '<p class="shortlists-acts shortlists-foot">' + (outs ? act('clear-out', {}, esc(V.crossedText(outs))) : '') +
      act('delete', {}, 'delete this list') + '</p>';
  }

  function moveBarHtml(list) {
    var n = ui.move.picks.length;
    var others = lists.all().filter(function (other) { return other.name !== list.name; });
    return '<div class="shortlists-movebar" role="group" aria-label="move recipes"><p class="shortlists-fact">' + esc(V.moveText(n)) + '</p>' +
      '<div class="shortlists-targets">' + others.map(function (other) {
        return '<button type="button" class="btn-tag" data-act="move-to" data-list="' + esc(other.name) +
          '" data-fk="move-to|' + esc(other.name) + '"' + (n ? '' : ' aria-disabled="true"') + '>' +
          '<span class="tag-shape" aria-hidden="true"></span>' + esc(other.name) + '</button>';
      }).join('') + '</div>' + newListForm('move', ' data-move="1"') + '</div>';
  }

  function stepperHtml(listName, r, n) {
    var title = site.title(r.slug);
    var one = site.unitWord(r.slug, 1);
    return '<span class="recipe-scale-controls shortlists-stepper">' +
      '<button type="button" class="recipe-scale-step" data-act="less" data-list="' + esc(listName) + '" data-slug="' + esc(r.slug) +
      '" data-fk="less|' + esc(listName + '|' + r.slug) + '" aria-label="' + esc('one fewer ' + one + ' of ' + title) + '"' +
      (site.step(r.slug, n, -1) === n ? ' disabled' : '') + '>−</button>' +
      '<span class="recipe-scale"><span class="shortlists-step-n">' + (n === 0.5 ? '½' : n) + '</span> ' +
      '<span class="recipe-scale-word">' + esc(site.unitWord(r.slug, n)) + '</span></span>' +
      '<button type="button" class="recipe-scale-step" data-act="more" data-list="' + esc(listName) + '" data-slug="' + esc(r.slug) +
      '" data-fk="more|' + esc(listName + '|' + r.slug) + '" aria-label="' + esc('one more ' + one + ' of ' + title) + '"' +
      (site.step(r.slug, n, 1) === n ? ' disabled' : '') + '>+</button></span>';
  }

  // The index row's line of main ingredients (_includes/food/recipe-row.html).
  function mainsHtml(slug) {
    var mains = site.mains(slug);
    return mains.length ? '<div class="ingredient-list">' + mains.map(function (ing) {
      return '<span class="ingredient-pill' + (ing.staple ? ' ingredient-pill--pantry' : '') + '">' + esc(ing.name) + '</span>';
    }).join('<span class="ingredient-sep">,</span> ') + '</div>' : '';
  }

  /* One recipe's row. `have` is the menu's shopping lines, for what an
     unticked recipe would add; `plain` rows (the shopping view's) have no
     grip, no crossing out and no ingredients. */
  function rowHtml(list, r, have, plain) {
    var here = site.known(r.slug);
    var title = here ? site.title(r.slug) : V.nameOf(r);
    var out = r.crossed_out === true;
    var off = out || !here;
    var data = { list: list.name, slug: r.slug };
    var n = here ? site.count(r.slug, r.portions) : 0;
    var sub;
    if (out) sub = fact(V.offText(r, here)) + act('put-back', data, 'put back') + SEP + act('remove', data, 'remove');
    else if (!here) sub = fact(V.offText(r, here));
    else if (r.cook === true) sub = (site.scalable(r.slug) ? stepperHtml(list.name, r, n) : '') + priceHtml(r.slug);
    else sub = fact(V.addsText(V.newThings(site.lineKeys(r.slug), have))) + priceHtml(r.slug);

    var box = !plain && ui.move
      ? tickBox('move', { 'data-chg': 'pick', 'data-slug': r.slug, 'data-fk': 'pick|' + r.slug },
        ui.move.picks.indexOf(r.slug) !== -1, 'move ' + title)
      : tickBox('cook', { 'data-chg': 'cook', 'data-list': list.name, 'data-slug': r.slug, 'data-fk': 'cook|' + list.name + '|' + r.slug },
        r.cook === true, 'cook ' + title, off);
    var name = here
      ? '<a class="shortlists-row-title" href="' + esc(site.href(r.slug)) + '"><span>' + esc(title) + '</span></a>'
      : '<span class="shortlists-row-title"><span>' + esc(title) + '</span></span>';
    return '<li' + (plain ? '' : ' data-reorder-item') + ' data-slug="' + esc(r.slug) + '" class="shortlists-row' +
      (r.cook === true && !off ? ' is-cook' : '') + (out ? ' is-out' : '') + (here ? '' : ' is-missing') + '">' +
      (plain ? '' : '<button type="button" class="reorder-grip" data-fk="grip|' + esc(list.name + '|' + r.slug) +
        '" aria-describedby="shortlists-move-help" aria-label="' +
        esc('move ' + title + ': drag to reorder, or onto another list; arrow keys reorder') + '"></button>') +
      box + '<div class="shortlists-row-main">' + name + (plain ? '' : mainsHtml(r.slug)) + '<div class="shortlists-row-sub">' + sub + '</div></div>' +
      (plain || out ? '' : '<button type="button" class="shortlists-cross" data-act="cross-out" data-list="' + esc(list.name) +
        '" data-slug="' + esc(r.slug) + '" data-fk="cross|' + esc(list.name + '|' + r.slug) +
        '" aria-label="' + esc('cross out ' + title) + '"></button>') + '</li>';
  }

  function rowsHtml(list, have) {
    if (!list.recipes.length) {
      return '<p class="shortlists-empty">' + esc(V.emptyText(list)) + ' ' + browseLink() + '</p>';
    }
    return '<ol class="shortlists-rows" data-sort="recipes">' +
      list.recipes.map(function (r) { return rowHtml(list, r, have); }).join('') + '</ol>';
  }

  function listHtml(all) {
    var list = openList();
    if (!list) {
      return titleHtml('Shortlists') +
        '<p class="shortlists-empty">No shortlists yet. + SHORTLIST on any recipe starts one. ' + browseLink() + '</p>';
    }
    var have = site.flat(shop.build(site.entries(menuItems(all)))).map(function (row) { return row.key; });
    return headHtml(list) + rowsHtml(list, have) + footHtml(list);
  }

  // --- the menu card, on the right -------------------------------------------

  function dishesHtml(courses, showNames, prices) {
    return courses.map(function (course, i) {
      return (i ? '<p class="shortlists-menu-dot" aria-hidden="true">·</p>' : '') +
        (showNames ? '<p class="shortlists-menu-course shortlists-label">' + esc(course.name) + '</p>' : '') +
        '<ul class="shortlists-menu-dishes">' + course.recipes.map(function (r) {
          var n = site.count(r.slug, r.portions);
          var price = prices ? eachText(r.slug) : '';
          var unit = site.unitWord(r.slug, n);
          return '<li><a href="' + esc(site.href(r.slug)) + '">' + esc(site.title(r.slug)) + '</a>' +
            (prices ? '<span class="shortlists-menu-price shortlists-fact">' + esc((price ? price + ' · ' : '') + (n === 0.5 ? '½' : n) + ' ' + unit) + '</span>' : '') +
            '</li>';
        }).join('') + '</ul>';
    }).join('');
  }

  function menuLinkFor(all) {
    var courses = V.courses(all, site.known).map(function (course) {
      return { name: course.name, slugs: course.recipes.map(function (r) { return r.slug; }) };
    });
    return HTF.listsShare.menuLink(menuUrl, lists.menu(), courses);
  }

  function menuHtml(all) {
    var menu = lists.menu();
    var courses = V.courses(all, site.known);
    var items = menuItems(all);
    var name = ui.edit === 'menu'
      ? '<form data-form="menu-name"><label class="visually-hidden" for="shortlists-menu-name">menu name</label>' +
        '<input type="text" id="shortlists-menu-name" class="shortlists-name-input" data-edit maxlength="' +
        lists.NAME_MAX + '" value="' + esc(menu.name) + '" autocomplete="off"></form>'
      : '<button type="button" class="shortlists-menu-name' + (menu.name ? '' : ' is-blank') +
        '" data-act="edit-menu" data-fk="edit-menu" aria-label="name this menu">' + esc(menu.name || 'name this menu') + '</button>';
    var empty = V.menuEmptyText(all, site.known);
    var foot = items.length
      ? '<div class="shortlists-menu-foot">' +
        '<span class="shortlists-menu-links">' +
        '<a class="quiet-action quiet-action--pink" href="#shopping" data-fk="shop">shopping list' + ARROW + '</a>' +
        '<a class="quiet-action quiet-action--pink" href="' + esc(menuLinkFor(all)) + '" data-fk="share">share' + ARROW + '</a>' +
        act('names', {}, menu.show_list_names ? 'hide list names' : 'show list names',
          ' aria-pressed="' + !menu.show_list_names + '"') +
        '</span></div>'
      : '';
    return '<div class="shortlists-menu-wrap">' +
      '<section class="shortlists-menu" aria-label="menu"><h2 class="shortlists-menu-word">MENU</h2>' + name +
      '<p class="shortlists-menu-orn" aria-hidden="true">···</p>' +
      (empty ? '<p class="shortlists-menu-none">' + esc(empty) + '</p>'
        : dishesHtml(courses, menu.show_list_names, costsOn())) + foot + '</section></div>';
  }

  // --- shopping for the menu, in the middle ----------------------------------

  function ticked() {
    return shared ? sharedTicks : lists.aside.ticked();
  }

  function ticksFor(on) {
    return {
      box: function (key) {
        return '<input type="checkbox" class="shopping-list-tick" data-key="' + esc(key) + '" data-fk="tick|' + esc(key) + '"' +
          (on.indexOf(key) !== -1 ? ' checked' : '') + '>';
      },
      rowClass: function (key) { return on.indexOf(key) !== -1 ? ' is-ticked' : ''; }
    };
  }

  // A line's breakdown stays open through redraws, for this visit only.
  var opened = {};

  /* The aisles for `items`, with the total under them where costs show.
     `listsOf`, if given, names the lists a recipe is cooked from. */
  function shoppingHtml(items, listsOf) {
    if (!items.length) {
      return '<p class="shortlists-empty">Nothing to buy until something on the menu is ticked to cook.</p>';
    }
    var aisles = aislesFor(items);
    var rows = site.flat(aisles);
    var total = costsOn() ? shop.total(rows) : null;
    if (!costsOn()) rows.forEach(function (row) { delete row.cost; });
    var on = ticked();
    return '<section class="shopping-list" id="shopping-list" aria-label="shopping list">' +
      '<div class="shopping-list-aisles">' + shop.aislesHtml(aisles, ticksFor(on), {
        open: function (key) { return !!opened[key]; }, listsOf: listsOf
      }) + '</div>' +
      (total ? '<p class="shopping-list-total">' + esc(total.text) + '</p>' : '') +
      '<p class="shopping-list-untick-row"><button type="button" class="shopping-list-untick" data-act="untick-all"' +
      (rows.some(function (row) { return on.indexOf(row.key) !== -1; }) ? '' : ' hidden') + '>Untick all</button></p></section>';
  }

  function settle(items) {
    var now = {};
    items.forEach(function (item) {
      now[item.slug] = (now[item.slug] || 0) + site.count(item.slug, item.portions);
    });
    lists.aside.settle(now, site.lineKeys);
  }

  function shopHtml(all) {
    var courses = V.courses(all, site.known);
    var items = menuItems(all);
    settle(items);
    var groups = courses.map(function (course) {
      var list = all.filter(function (l) { return l.name === course.name; })[0];
      return '<div class="shortlists-group"><button type="button" class="shortlists-group-name shortlists-label" data-act="open" data-list="' +
        esc(course.name) + '" data-fk="group|' + esc(course.name) + '">' + esc(course.name) + ARROW + '</button></div>' +
        '<ol class="shortlists-rows">' + course.recipes.map(function (r) { return rowHtml(list, r, [], true); }).join('') + '</ol>';
    }).join('');
    var names = {};
    items.forEach(function (item) {
      var url = site.url(item.slug);
      names[url] = names[url] || [];
      if (names[url].indexOf(item.list) === -1) names[url].push(item.list);
    });
    return '<div class="shortlists-head">' + titleHtml('Shopping for the menu', ' tabindex="-1" data-shop-heading') +
      (site.hasCosts ? '<p class="shortlists-acts">' + costsButton() + '</p>' : '') +
      '<p class="shortlists-count shortlists-fact">' + esc(V.shopCountText(items.length, courses.length)) + '</p></div>' +
      groups + '<div class="shortlists-shopping">' +
      shoppingHtml(items, function (url) { return names[url] || []; }) + '</div>';
  }

  // --- a link from before this page, shown and not kept -----------------------

  function sharedHtml() {
    var staged = V.cooked(shared, site.known);
    var lacking = V.missing(shared, site.known).length;
    return '<div class="shortlists-head">' + titleHtml(fromLink.name || 'a shared shortlist (' + shared.recipes.length + ')') +
      '<p class="shortlists-count shortlists-fact">' + (fromLink.name ? esc(V.plural(shared.recipes.length, 'recipe')) + '. ' : '') +
      'Sent as a link. Nothing is saved until “keep these”.' +
      (lacking ? ' ' + esc(V.plural(lacking, 'recipe')) + ' not on this site.' : '') + '</p>' +
      '<p class="shortlists-acts">' + act('keep-shared', {}, 'keep these') + SEP + act('drop-shared', {}, 'not now') + '</p></div>' +
      '<ol class="shortlists-rows">' + shared.recipes.map(function (r) {
        var known = site.known(r.slug);
        var n = known ? site.count(r.slug, r.portions) : 0;
        var sub = !known ? 'not on this site' : r.cook === true ? (n === 0.5 ? '½' : n) + ' ' + site.unitWord(r.slug, n) : '';
        return '<li data-slug="' + esc(r.slug) + '" class="shortlists-row' + (!known ? ' is-missing' : r.cook === true ? ' is-cook' : '') +
          '"><div class="shortlists-row-main">' +
          (known ? '<a class="shortlists-row-title" href="' + esc(site.href(r.slug)) + '"><span>' + esc(site.title(r.slug)) + '</span></a>'
            : '<span class="shortlists-row-title"><span>' + esc(V.nameOf(r)) + '</span></span>') +
          (sub ? '<div class="shortlists-row-sub">' + fact(sub) + '</div>' : '') + '</div></li>';
      }).join('') + '</ol>' +
      (staged.length ? '<div class="shortlists-shopping">' + shoppingHtml(staged, null) + '</div>' : '');
  }

  // --- drawing ---------------------------------------------------------------

  function render() {
    var active = document.activeElement;
    var fk = active && active.getAttribute ? active.getAttribute('data-fk') : null;
    var all = lists.all();
    var which = view();
    root.classList.toggle('is-shared', which === 'shared');
    railEl.innerHTML = which === 'shared' ? '' : railHtml();
    mainEl.innerHTML = which === 'shared' ? sharedHtml() : which === 'shop' ? shopHtml(all) : listHtml(all);
    sideEl.innerHTML = which === 'shared' || !all.length ? '' : menuHtml(all);
    var edit = root.querySelector('[data-edit]');
    if (edit) {
      edit.focus();
      edit.select();
    } else if (fk) {
      var again = Array.prototype.filter.call(root.querySelectorAll('[data-fk]'), function (el) {
        return el.getAttribute('data-fk') === fk;
      })[0];
      if (again) again.focus({ preventScroll: true });
    }
    markTitle();
    markCooked();
    if (HTF.tagShapes) HTF.tagShapes();
    showData();
  }

  // The title's rule goes under its last line once last-line-rule.js, which
  // loads after this file, is there to measure it.
  function markTitle() {
    var title = root.querySelector('[data-title]');
    if (title && HTF.lastLineRule && !root.hidden) HTF.lastLineRule.mark(title);
  }

  // A cooked row's name wears a drawn highlighter stroke on each line, keyed
  // by its recipe so the stroke is the same after every draw. decorations.js
  // loads after this file, and a line is only known once it is measured.
  function markCooked() {
    if (!HTF.highlightLines || root.hidden) return;
    Array.prototype.forEach.call(root.querySelectorAll('.shortlists-row.is-cook'), function (row) {
      var name = row.querySelector('.shortlists-row-title > span');
      if (name) HTF.highlightLines(name, row.getAttribute('data-slug'));
    });
  }

  // --- changes ---------------------------------------------------------------

  function createFrom(form) {
    var input = form.querySelector('input');
    var made = lists.create(input.value);
    var problem = form.nextElementSibling;
    // A name in use is refused where it was typed, and stays to be changed.
    problem.textContent = made.error === 'clash' ? V.nameProblemText('clash', lists.core.cleanName(input.value)) : '';
    problem.hidden = !problem.textContent;
    if (made.error) {
      input.focus();
      return null;
    }
    return made.name;
  }

  function commitEdit(form) {
    if (!ui.edit) return;
    var value = form.querySelector('input').value;
    if (form.getAttribute('data-form') === 'menu-name') {
      lists.setMenuName(value);
    } else {
      var list = openList();
      var done = list ? lists.rename(list.name, value) : { error: 'gone' };
      ui.problem = done.error === 'clash' ? V.nameProblemText('clash', lists.core.cleanName(value)) : '';
      if (!done.error) lists.aside.setOpen(done.name);
    }
    ui.edit = '';
    render();
  }

  var actions = {
    open: function (d) {
      if (shared) return;
      setOpen(d.list);
    },
    rename: function () { ui.edit = 'list'; ui.confirm = false; ui.problem = ''; ui.share = null; },
    share: function () {
      var list = openList();
      if (ui.share || !list) { ui.share = null; return; }
      var sent = ui.share = { said: '' };
      if (!navigator.clipboard || !navigator.clipboard.writeText) return;
      navigator.clipboard.writeText(HTF.listsShare.listLink(pageUrl, list)).then(
        function () { sent.said = 'copied'; if (ui.share === sent) render(); },
        function () { sent.said = 'refused'; if (ui.share === sent) render(); });
    },
    'delete': function () { ui.confirm = true; ui.edit = ''; },
    'delete-no': function () { ui.confirm = false; },
    'delete-yes': function () {
      var list = openList();
      if (list) lists.remove(list.name);
      ui.confirm = false;
      ui.move = null;
    },
    move: function () { ui.move = ui.move ? null : { picks: [] }; },
    'move-to': function (d) {
      var list = openList();
      if (!list || !ui.move || !ui.move.picks.length) return;
      lists.moveTo(list.name, ui.move.picks, d.list);
      announce('Moved ' + V.plural(ui.move.picks.length, 'recipe') + ' to ' + d.list + '.');
      ui.move.picks = [];
    },
    costs: function () { lists.aside.setCosts(!lists.aside.costs()); },
    names: function () { lists.setShowListNames(!lists.menu().show_list_names); },
    'edit-menu': function () { ui.edit = 'menu'; },
    less: function (d) { step(d, -1); },
    more: function (d) { step(d, 1); },
    'cross-out': function (d) { lists.setCrossedOut(d.list, d.slug, true); },
    'put-back': function (d) { lists.setCrossedOut(d.list, d.slug, false); },
    remove: function (d) { lists.drop(d.list, d.slug); },
    'clear-out': function () {
      var list = openList();
      if (list) lists.dropCrossedOut(list.name);
    },
    'untick-all': function () {
      if (shared) sharedTicks = [];
      else lists.aside.untickAll();
    },
    'keep-shared': function () {
      var incoming = lists.core.empty();
      incoming.lists.push(shared);
      var names = lists.bringIn(incoming, false);
      lists.aside.setOpen(names[0]);
      location.replace(location.pathname);
    },
    'drop-shared': function () { location.replace(location.pathname); }
  };

  function step(d, way) {
    var list = lists.get(d.list);
    var r = list && list.recipes.filter(function (x) { return x.slug === d.slug; })[0];
    if (!r) return;
    lists.setPortions(d.list, d.slug, site.step(d.slug, site.count(d.slug, r.portions), way));
  }

  root.addEventListener('click', function (ev) {
    var toggle = ev.target.closest('[data-from-toggle]');
    if (toggle) {
      var open = toggle.getAttribute('aria-expanded') !== 'true';
      opened[toggle.getAttribute('data-from-toggle')] = open;
      toggle.setAttribute('aria-expanded', String(open));
      document.getElementById(toggle.getAttribute('aria-controls')).hidden = !open;
      return;
    }
    var button = ev.target.closest('[data-act]');
    if (!button || !root.contains(button)) return;
    if (button.getAttribute('aria-disabled') === 'true') return;
    var name = button.getAttribute('data-act');
    if (!actions[name]) return;
    actions[name](button.dataset);
    render();
  });

  // The link is copied by selecting it where the clipboard is refused.
  root.addEventListener('focusin', function (ev) {
    if (ev.target.hasAttribute && ev.target.hasAttribute('data-share-link')) ev.target.select();
  });

  root.addEventListener('change', function (ev) {
    var box = ev.target;
    if (box.classList.contains('shopping-list-tick')) {
      var key = box.getAttribute('data-key');
      if (shared) {
        sharedTicks = sharedTicks.filter(function (k) { return k !== key; });
        if (box.checked) sharedTicks.push(key);
      } else {
        lists.aside.setTicked(key, box.checked);
      }
      box.closest('li').classList.toggle('is-ticked', box.checked);
      var untick = root.querySelector('.shopping-list-untick');
      if (untick) untick.hidden = !root.querySelector('.shopping-list-tick:checked');
      return;
    }
    var what = box.getAttribute('data-chg');
    if (!what) return;
    var d = box.dataset;
    if (what === 'on-menu') lists.setOnMenu(d.list, box.checked);
    else if (what === 'cook') lists.setCook(d.list, d.slug, box.checked);
    else if (what === 'pick' && ui.move) {
      var at = ui.move.picks.indexOf(d.slug);
      if (at === -1) ui.move.picks.push(d.slug); else ui.move.picks.splice(at, 1);
    }
    render();
  });

  root.addEventListener('submit', function (ev) {
    var form = ev.target;
    var kind = form.getAttribute('data-form');
    if (!kind) return;
    ev.preventDefault();
    if (kind === 'rename' || kind === 'menu-name') { commitEdit(form); return; }
    var from = openList();
    var picks = ui.move ? ui.move.picks.slice() : [];
    var name = createFrom(form);
    if (!name) return;
    if (form.hasAttribute('data-move') && ui.move && from) {
      // Named from the move bar: the ticked recipes go to it, and the list stays open.
      lists.moveTo(from.name, picks, name);
      ui.move.picks = [];
      announce('Made ' + name + (picks.length ? ', with ' + V.plural(picks.length, 'recipe') + ' moved to it.' : '.'));
    } else {
      setOpen(name);
      announce('Made ' + name + '.');
    }
    render();
  });

  // Leaving a name box keeps what was typed, as Enter does.
  root.addEventListener('focusout', function (ev) {
    var input = ev.target;
    if (!input.matches || !input.matches('[data-edit]')) return;
    setTimeout(function () {
      if (ui.edit && document.body.contains(input)) commitEdit(input.form);
    }, 0);
  });

  root.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && (ui.edit || ui.confirm)) {
      ui.edit = '';
      ui.confirm = false;
      render();
      return;
    }
    var grip = ev.target.closest && ev.target.closest('.reorder-grip');
    if (!grip || (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown')) return;
    ev.preventDefault();
    var item = grip.closest('[data-reorder-item]');
    var siblings = Array.prototype.filter.call(item.parentNode.children, function (el) {
      return el.hasAttribute('data-reorder-item');
    });
    var from = siblings.indexOf(item);
    var to = from + (ev.key === 'ArrowUp' ? -1 : 1);
    if (to < 0 || to >= siblings.length) return;
    moved(item, to, siblings.length);
    render();
  });

  // A row let go in a new place: a list among the lists, a recipe on its list.
  function moved(item, to, total) {
    var slug = item.getAttribute('data-slug');
    if (slug) {
      var list = openList();
      lists.moveRecipe(list.name, slug, to);
      announce(V.movedText(site.title(slug) || slug, to, total));
    } else {
      var name = item.getAttribute('data-list');
      lists.moveList(name, to);
      announce(V.movedText(name, to, total));
    }
  }

  if (HTF.dragReorder) {
    HTF.dragReorder.attach(root, {
      grip: '.reorder-grip',
      item: '[data-reorder-item]',
      onDrop: function (item, from, to) {
        moved(item, to, item.parentNode.children.length);
        render();
      },
      // A recipe can be let go on another list on the left, and moves there.
      dropOn: '.shortlists-lists > li',
      canDropOn: function (item, target) {
        var list = openList();
        return item.hasAttribute('data-slug') && !!list && target.getAttribute('data-list') !== list.name;
      },
      onDropOn: function (item, target) {
        var list = openList();
        var to = target.getAttribute('data-list');
        lists.moveTo(list.name, [item.getAttribute('data-slug')], to);
        announce('Moved to ' + to + '.');
        render();
      }
    });
  }

  // --- back up or bring in ---------------------------------------------------

  var backup = root.querySelector('[data-shortlists-backup]');
  var box = backup.querySelector('[data-backup-box]');
  var msg = backup.querySelector('[data-backup-msg]');
  var confirmEl = backup.querySelector('[data-backup-confirm]');

  function say(text) {
    msg.textContent = text;
  }

  // While the section is open the box holds the lists as they are, until
  // something else is pasted over it: `shown` is what the page last put there.
  var shown = '';
  function showData() {
    if (!backup.open || (box.value.trim() !== '' && box.value !== shown)) return;
    shown = lists.text();
    box.value = shown;
  }

  backup.addEventListener('toggle', showData);

  function bring(replace) {
    confirmEl.hidden = true;
    var read = lists.read(box.value);
    if (read.error) { say(read.error); return; }
    if (!replace && box.value.trim() === lists.text()) {
      say('The box holds the data for the lists here already. Paste other data over it to import.');
      return;
    }
    var lacking = 0;
    read.state.lists.forEach(function (list) { lacking += V.missing(list, site.known).length; });
    var names = lists.bringIn(read.state, replace);
    if (replace || !openList()) lists.aside.setOpen(names[0] || '');
    ui.edit = '';
    ui.confirm = false;
    ui.move = null;
    say(V.broughtText(read.state.lists.length, replace, lacking));
    box.value = '';
    render();
  }

  backup.querySelector('[data-backup-copy]').addEventListener('click', function () {
    box.value = '';
    showData();
    confirmEl.hidden = true;
    say('The data is in the box: select it and copy.');
    if (!navigator.clipboard || !navigator.clipboard.writeText) return;
    navigator.clipboard.writeText(box.value).then(
      function () { say('Copied.'); },
      function () { say('Copying was refused here. The data is in the box: select it and copy.'); });
  });

  backup.querySelector('[data-backup-add]').addEventListener('click', function () { bring(false); });

  // Replacing asks first, with the count it removes; bad text never gets that far.
  backup.querySelector('[data-backup-replace]').addEventListener('click', function () {
    var read = lists.read(box.value);
    if (read.error) { confirmEl.hidden = true; say(read.error); return; }
    backup.querySelector('[data-backup-question]').textContent = V.replaceQuestion(lists.all().length);
    confirmEl.hidden = false;
    say('');
    backup.querySelector('[data-backup-no]').focus();
  });

  backup.querySelector('[data-backup-yes]').addEventListener('click', function () {
    bring(true);
    window.scrollTo(0, 0);
  });

  backup.querySelector('[data-backup-no]').addEventListener('click', function () {
    confirmEl.hidden = true;
  });

  // --- starting --------------------------------------------------------------

  window.addEventListener('hashchange', function () {
    ui.edit = '';
    ui.confirm = false;
    ui.move = null;
    render();
    if (view() === 'shop') {
      window.scrollTo(0, 0);
      var heading = root.querySelector('[data-shop-heading]');
      if (heading) heading.focus({ preventScroll: true });
    }
  });

  // Back from a recipe, or a change in another tab: the lists may have moved on.
  window.addEventListener('pageshow', function (ev) {
    if (!ev.persisted) return;
    lists.refresh();
    render();
  });
  window.addEventListener('storage', function (ev) {
    if (ev.key && !lists.owns(ev.key)) return;
    lists.refresh();
    render();
  });

  if (!shared) lists.fillTitles(site.title);
  render();
  root.hidden = false;
  // All loaded after this file: the title's rule, the highlighter and the
  // chips' tape. A line of a name moves with the column's width, with the
  // face and on paper, so the strokes are measured again at each.
  function markDrawn() {
    markTitle();
    markCooked();
    if (HTF.tagShapes) HTF.tagShapes();
  }
  document.addEventListener('DOMContentLoaded', markDrawn);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(markCooked);
  var wide = window.innerWidth;
  var resized = null;
  window.addEventListener('resize', function () {
    if (window.innerWidth === wide) return;
    wide = window.innerWidth;
    clearTimeout(resized);
    resized = setTimeout(markCooked, 120);
  });
  window.addEventListener('beforeprint', markCooked);
  window.addEventListener('afterprint', markCooked);
})();
