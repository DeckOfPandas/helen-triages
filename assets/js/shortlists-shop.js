// shortlists-shop.js: what the shortlists page reads from the build, as
// HTF.listsShop(measuresEl). MANUAL §8.9. The recipe blob by slug, a
// shopping-rows instance over it, and the sums the page shows: what the menu
// buys, what a recipe would add to it, and what each costs.

(function () {
  'use strict';

  var HTF = window.HTF;
  if (!HTF || !HTF.lists || !HTF.foodShoppingRows) return;

  function readJson(id, fallback) {
    var node = document.getElementById(id);
    if (!node) return fallback;
    try {
      return JSON.parse(node.textContent) || fallback;
    } catch (e) {
      console.warn('shortlists-shop.js: could not parse #' + id + ' — ' + e.message);
      return fallback;
    }
  }

  // `measuresEl` carries _includes/food/shopping-measures.html's attributes.
  HTF.listsShop = function (measuresEl) {
    var RECIPES = readJson('recipe-ingredients', {});
    var titles = {};
    var hrefs = {};
    // A slug's address: a published recipe before a draft of the same slug.
    var bySlug = {};
    Object.keys(RECIPES).forEach(function (url) {
      titles[url] = RECIPES[url].t || url;
      hrefs[url] = RECIPES[url].u || url;
      var slug = HTF.lists.slugOf(url);
      if (!bySlug[slug] || (/\/drafts\//.test(bySlug[slug]) && !/\/drafts\//.test(url))) bySlug[slug] = url;
    });

    function words(name) {
      return String((measuresEl && measuresEl.getAttribute(name)) || '').split(',').filter(Boolean);
    }

    var costUnits = readJson('food-cost-units', null);
    var shop = HTF.foodShoppingRows.create({
      recipes: RECIPES, titles: titles, hrefs: hrefs, escape: HTF.escapeHtml,
      containerNouns: words('data-container-nouns'),
      buildOptions: {
        aisles: readJson('recipe-aisles', []),
        wholeMeasures: words('data-whole-measures'),
        quarterMeasures: words('data-quarter-measures'),
        countNouns: words('data-count-nouns'),
        costUnits: costUnits
      }
    });

    function known(slug) {
      return Object.prototype.hasOwnProperty.call(bySlug, slug);
    }

    // What a stored number comes to for this recipe: its own where none is kept.
    function count(slug, stored) {
      return shop.count(bySlug[slug], stored);
    }

    function flat(aisles) {
      var rows = [];
      aisles.forEach(function (aisle) { rows = rows.concat(aisle.items); });
      return rows;
    }

    // `items` are { slug, portions }; the same recipe twice is bought twice.
    function entries(items) {
      var out = [];
      items.forEach(function (item) {
        var url = bySlug[item.slug];
        if (!url) return;
        out = out.concat(shop.entries(url, shop.scale(url, count(item.slug, item.portions))));
      });
      return out;
    }

    // The shopping lines a recipe adds to, whatever its count.
    var keys = {};
    function lineKeys(slug) {
      if (!known(slug)) return [];
      if (!keys[slug]) {
        keys[slug] = flat(shop.build(entries([{ slug: slug }]))).map(function (row) { return row.key; });
      }
      return keys[slug];
    }

    /* What a recipe costs at a count, as the shop's own sum ({ min, max,
       partial, unpriced }), or null where the build carries no costs or
       nothing in it could be priced. Kept, since every row asks. */
    var sums = {};
    function cost(slug, portions) {
      if (!costUnits || !known(slug)) return null;
      var n = count(slug, portions);
      var id = slug + '@' + n;
      if (!(id in sums)) {
        var total = shop.total(flat(shop.build(entries([{ slug: slug, portions: n }]))));
        sums[id] = total ? total.sum : null;
      }
      return sums[id];
    }

    /* What a count is of, said after the number: "portions", "batches of 12
       muffins", "turkey", or "× 20-cm cakes" for a thing whose name opens
       with its size. '' for a recipe that cannot be scaled. */
    function unitWord(slug, n) {
      var url = bySlug[slug];
      if (!url) return '';
      if (!shop.isBatch(url)) return shop.hasPortions(url) ? (n === 1 ? 'portion' : 'portions') : '';
      var made = RECIPES[url].m;
      var batches = n > 1 ? 'batches' : 'batch';
      if (!made || made.kind !== 'count' || !made.stem || /^batch/i.test(made.stem)) return batches;
      if (Number(made.base) !== 1) return batches + ' of ' + made.box + ' ' + made.stem;
      return (/^\d/.test(made.stem) ? '× ' : '') + HTF.shoppingList.unitLabel(String(made.stem), n);
    }

    return {
      shop: shop, hasCosts: !!costUnits,
      known: known, count: count, entries: entries, flat: flat, lineKeys: lineKeys,
      cost: cost, unitWord: unitWord,
      scalable: function (slug) {
        var url = bySlug[slug];
        return !!url && (shop.isBatch(url) || shop.hasPortions(url));
      },
      step: function (slug, n, way) { return shop.stepCount(bySlug[slug], n, way); },
      title: function (slug) { return known(slug) ? titles[bySlug[slug]] : ''; },
      href: function (slug) { return known(slug) ? hrefs[bySlug[slug]] : ''; },
      // The build's key for a recipe, which a shopping row names it by.
      url: function (slug) { return bySlug[slug] || ''; },
      cupboard: shop.cupboardMatcher(readJson('food-cupboard', {}))
    };
  };
})();
