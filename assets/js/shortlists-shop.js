// shortlists-shop.js: what the shortlists and shopping pages both read from
// the build (#1521), as HTF.listsShop(measuresEl). MANUAL §8.9. The recipe
// blob, a shopping-rows instance over it, and a stored address resolved to
// one the build has (HTF.lists.core.resolve).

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

    return {
      shop: shop, titles: titles, hrefs: hrefs, resolve: resolve, lineKeys: lineKeys,
      title: function (url) {
        var site = resolve(url);
        return site ? titles[site] : String(url).replace(/\/$/, '').split('/').pop();
      }
    };
  };
})();
