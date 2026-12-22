// shortlists-shop.js: what the shortlists and shopping pages both read from
// the build (#1521), as HTF.listsShop(measuresEl). MANUAL §8.9. The recipe
// blob, a shopping-rows instance over it, and a stored address resolved to
// one the build has (HTF.lists.core.resolve). HTF.listsShop.copy copies a
// link for either page's "share".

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
    var known = Object.keys(RECIPES);
    var titles = {};
    var hrefs = {};
    known.forEach(function (url) {
      titles[url] = RECIPES[url].t || url;
      hrefs[url] = RECIPES[url].u || url;
    });

    function words(name) {
      return String((measuresEl && measuresEl.getAttribute(name)) || '').split(',').filter(Boolean);
    }

    var shop = HTF.foodShoppingRows.create({
      recipes: RECIPES, titles: titles, hrefs: hrefs, escape: HTF.escapeHtml,
      containerNouns: words('data-container-nouns'),
      buildOptions: {
        aisles: readJson('recipe-aisles', []),
        wholeMeasures: words('data-whole-measures'),
        quarterMeasures: words('data-quarter-measures'),
        countNouns: words('data-count-nouns'),
        costUnits: readJson('food-cost-units', null)
      }
    });

    // A stored address as this build's, or null: a draft is absent from the live site.
    function resolve(url) {
      return HTF.lists.core.resolve(url, known);
    }

    // The shopping lines a recipe adds to, whatever its count.
    function lineKeys(url) {
      var keys = [];
      var site = resolve(url);
      if (!site) return keys;
      shop.build(shop.entries(site, 1)).forEach(function (aisle) {
        aisle.items.forEach(function (row) { keys.push(row.key); });
      });
      return keys;
    }

    // A link HTF.listsShare read, as this build's recipes at the link's
    // portions or each recipe's own; `missing` counts the slugs it lacks.
    var bySlug = null;
    function resolveLink(read) {
      if (!bySlug) {
        bySlug = {};
        known.forEach(function (url) { bySlug[HTF.listsShare.slugOf(url)] = url; });
      }
      var items = [];
      var missing = 0;
      read.items.forEach(function (item) {
        var url = bySlug[item.slug];
        if (!url) { missing += 1; return; }
        // A link from before a recipe moved to `makes:` counts portions.
        var count = item.portions && !item.made ? HTF.lists.inMade(url, item.portions) : item.portions;
        items.push({ recipe: url, portions: count || shop.defaultCount(url), cooking: item.cooking === true });
      });
      return { name: read.name, items: items, missing: missing };
    }

    return {
      shop: shop, titles: titles, hrefs: hrefs, resolve: resolve, lineKeys: lineKeys, resolveLink: resolveLink,
      cupboard: shop.cupboardMatcher(readJson('food-cupboard', {})),
      title: function (url) {
        var site = resolve(url);
        return site ? titles[site] : String(url).replace(/\/$/, '').split('/').pop();
      }
    };
  };

  // "share": the link to the clipboard, and the button says so for a moment;
  // with no clipboard, it is offered to copy by hand.
  HTF.listsShop.copy = function (button, link, announce) {
    var said = button.textContent;
    function done() {
      button.textContent = 'copied \u2713';
      announce('Link copied.');
      setTimeout(function () { button.textContent = said; }, 1500);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link).then(done, function () { window.prompt('Copy this link:', link); });
    } else {
      window.prompt('Copy this link:', link);
    }
  };
})();
