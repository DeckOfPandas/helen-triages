// food-shopping-rows.js: the words and markup of a food shopping list, as
// strings, for any page that draws one (#801, #1297, #1521). No DOM: loaded as
// a <script> onto HTF.foodShoppingRows, and by require() in the tests.
//
// `create(config)` takes what the page knows: the recipe blob the build emits
// (`p`, `y`, `k`, `w`, `h`, `m`, `i`), each recipe's title and href, the
// container nouns, the build() options and an HTML escaper. A row's count is
// the caller's: portions for a `serves:` recipe, batches for a `makes:` one.

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory(require('./shopping-list.js'), require('./food-shopping-list.js'));
  } else {
    root.HTF = root.HTF || {};
    root.HTF.foodShoppingRows = factory(root.HTF.shoppingList, root.HTF.foodShoppingList);
  }
})(typeof window !== 'undefined' ? window : this, function (shoppingList, foodShoppingList) {
  'use strict';

  var foldUnit = shoppingList.foldUnit;
  var unitLabel = shoppingList.unitLabel;

  function create(config) {
    var RECIPES = config.recipes || {};
    var titles = config.titles || {};
    var hrefs = config.hrefs || {};
    var CONTAINER_NOUNS = config.containerNouns || [];
    var options = config.buildOptions || {};
    var esc = config.escape;

    function recipe(url) { return RECIPES[url] || null; }
    function title(url) { return titles[url] || url; }

    // A recipe with a portion count can be scaled by people; asked of the
    // recipe, never of a stored number.
    function hasPortions(url) {
      var r = recipe(url);
      return !!(r && r.p > 0);
    }

    // A `makes:` recipe counts batches: `w`, `h` and `m` are the recipe page's
    // own figures (#1286).
    function isBatch(url) {
      var r = recipe(url);
      return !!(r && r.w);
    }

    function halfOffered(url) {
      return isBatch(url) && !!RECIPES[url].h;
    }

    // What a recipe starts at: its own portions, or one batch.
    function defaultCount(url) {
      if (!isBatch(url) && hasPortions(url)) return RECIPES[url].p;
      return 1;
    }

    // A stored count made into one the recipe can take: a half only where the
    // build offers one, whole portions only.
    function count(url, stored) {
      var n = Number(stored);
      if (!(n > 0)) return defaultCount(url);
      if (isBatch(url)) return (n < 1 && !halfOffered(url)) ? 1 : n;
      if (!hasPortions(url)) return 1;
      return Math.max(1, Math.round(n));
    }

    function scale(url, n) {
      if (isBatch(url)) return n;
      if (!hasPortions(url)) return 1;
      return n / RECIPES[url].p;
    }

    /* A typed or stepped batch figure. The spinner moves in halves so that it
       can reach ½, which means it also lands on 1½: that goes on to the next
       whole batch in the direction it was travelling. null for nothing usable. */
    function batchCount(url, raw, previous) {
      var n = Number(raw);
      if (!isFinite(n) || n <= 0) return null;
      if (n < 1) return halfOffered(url) ? 0.5 : 1;
      if (n % 1 !== 0) return n > previous ? Math.ceil(n) : Math.floor(n);
      return Math.min(99, n);
    }

    function portionCount(raw) {
      var n = Math.round(Number(raw));
      if (!isFinite(n) || n < 1) return null;
      return Math.min(99, n);
    }

    /* Is a word of the yield already in the title? Compared in the singular
       both sides, so "pies" finds "Pie". */
    function wordInTitle(word, text) {
      var wanted = foldUnit(word);
      if (!wanted) return false;
      // A hyphened word counts whole and by its parts: "Sacher-Torte" names a torte.
      return String(text).toLowerCase().split(/[\s,()\/&]+/).some(function (w) {
        return w !== '' && (foldUnit(w) === wanted || w.split('-').some(function (part) {
          return part !== '' && foldUnit(part) === wanted;
        }));
      });
    }

    /* "Sweet Potato Chocolate Brownies" before "squares" is "Brownie": the
       last word before any " with ...", a plain plural only. */
    function singularHead(text) {
      text = String(text);
      var cut = text.search(/\s+with\s+/i);
      var head = cut === -1 ? text : text.slice(0, cut);
      var tail = cut === -1 ? '' : text.slice(cut);
      var match = /^(.*?)([A-Za-zÀ-ɏ]+)$/.exec(head);
      if (!match || !/[^su]s$/i.test(match[2])) return text;
      var single = foldUnit(match[2]);
      if (!single || single === match[2].toLowerCase()) return text;
      if (/^[A-Z]/.test(match[2])) single = single.charAt(0).toUpperCase() + single.slice(1);
      return match[1] + single + tail;
    }

    /* The thing made said after the title's own noun, so before any " with
       ...": "Potato Cake pieces with Smoked Salmon", never "... Salmon pieces". */
    function thingAfterHead(text, thing) {
      var named = singularHead(text);
      var cut = named.search(/\s+with\s+/i);
      if (cut === -1) return { title: named, post: ' ' + thing };
      return { title: named.slice(0, cut) + ' ' + thing + named.slice(cut), post: '' };
    }

    /* The words around the recipe's name: `word` is what the number counts.
         [2] batches of 18 [Peanut Butter Cookies]    title names the thing
         [1] batch of 24 [Guinness ... Cake] squares  it does not: said after
         [2] × [Lemon Meringue Pie]                   one whole thing
         [2] jars of [Peanut Sauce]                   a container holds it
         [3] [Rainbow Confetti] traybakes             one thing that is it */
    function rowWords(url, text, n) {
      var out = { word: '', pre: '', title: text, post: '' };
      if (!isBatch(url)) {
        out.word = n === 1 ? 'portion of' : 'portions of';
        return out;
      }
      out.word = n > 1 ? 'batches of' : 'batch of';
      var made = RECIPES[url].m;
      if (!(made && made.kind === 'count' && made.stem)) return out;
      // "enough marinade for 4 portions of fish" says what it is for after the name.
      if (/^enough\s/i.test(String(made.prefix || ''))) {
        out.post = ', ' + made.prefix + ' ' + made.box + ' ' + made.stem + String(made.rest || '');
        return out;
      }

      var words = String(made.stem).split(/\s+/);
      var group = made.invariable ? words.shift() : '';
      var noun = words.length ? words[words.length - 1] : '';
      var named = !noun || wordInTitle(noun, text);
      var before = words.slice(0, -1).filter(function (w) {
        return !wordInTitle(w, text);
      }).join(' ');
      var lead = (group ? group + ' ' : '') + (before ? before + ' ' : '');

      if (Number(made.base) === 1) {
        var times = made.times ? '× ' : '';
        if (!named && CONTAINER_NOUNS.indexOf(foldUnit(noun)) !== -1) {
          out.word = times + lead + (n > 1 ? unitLabel(noun, 2) : noun) + ' of';
          return out;
        }
        if (named) {
          out.word = group || '×';
          out.pre = before ? before + ' ' : '';
          return out;
        }
        out.word = (times + group).trim();
        out.pre = before ? before + ' ' : '';
        var thing = thingAfterHead(text, n > 1 ? unitLabel(noun, 2) : noun);
        out.title = thing.title;
        out.post = thing.post;
        return out;
      }

      // `makes: "3 batches (...)"` counts batches already.
      if (!made.box || /^batch/i.test(String(made.stem))) return out;
      out.pre = made.box + ' ' + (group ? group + ' ' : '');
      if (!named) {
        var said = thingAfterHead(text, words.join(' ') + String(made.rest || ''));
        out.title = said.title;
        out.post = said.post;
      }
      return out;
    }

    function recipeLink(url, text, href) {
      return '<a class="shopping-list-recipe-link" href="' +
        esc(href || hrefs[url] || url) + '">' + esc(text || title(url)) + '</a>';
    }

    // Everything after the box; the caller rewrites it in place as a number
    // is typed, so the box is never re-rendered under the caret.
    function rowInner(url, n, href) {
      var words = rowWords(url, title(url), n);
      return '<span class="shopping-list-count-word">' +
        esc(words.word) + '</span>' + (words.word ? ' ' : '') +
        esc(words.pre) + recipeLink(url, words.title, href) + esc(words.post);
    }

    /* The same words split for the shortlists page's columns (#1521): the
       unit after the box ("batches of 40", "× 20-cm"), then the name. */
    function unitText(url, n) {
      var words = rowWords(url, title(url), n);
      return (words.word + ' ' + words.pre).replace(/\s+/g, ' ').trim();
    }

    function nameHtml(url, n, href) {
      var words = rowWords(url, title(url), n);
      return recipeLink(url, words.title, href) + esc(words.post);
    }

    /* What − or + makes of a count: one portion or one batch either way,
       with the half batch below one where the build offers it. The same
       number back means the end is reached. */
    function stepCount(url, n, way) {
      if (way > 0) return n < 1 ? 1 : Math.min(99, n + 1);
      if (n > 1) return n - 1;
      return isBatch(url) && halfOffered(url) ? 0.5 : n;
    }

    /* What a row costs as cooked, n portions or batches of it (#1458):
       { min, max, partial, text }, or null where nothing is costed. */
    function rowCost(url, n) {
      if (!options.costUnits || !has(url)) return null;
      return foodShoppingList.recipeCost(entries(url, scale(url, n)), 1, options);
    }

    /* Several rows' costs added, for a list's subtotal and everything's
       total: partial if any part is. null where none is costed. */
    function sumCosts(costs) {
      var known = costs.filter(Boolean);
      if (!known.length) return null;
      var sum = { min: 0, max: 0, partial: false };
      known.forEach(function (c) {
        sum.min += c.min;
        sum.max += c.max;
        sum.partial = sum.partial || !!c.partial || known.length < costs.length;
      });
      sum.text = foodShoppingList.moneyText(sum);
      return sum;
    }

    function has(url) { return Object.prototype.hasOwnProperty.call(RECIPES, url); }

    // What a screen reader is told the box counts: it cannot move with the number.
    function boxLabel(url) {
      var made = RECIPES[url] && RECIPES[url].m;
      var single = made && made.kind === 'count' && Number(made.base) === 1 && made.stem;
      return single ? 'how many: ' : 'batches of ';
    }

    function yieldText(url) {
      var r = recipe(url);
      if (!r || !r.y) return '';
      return (r.k || 'serves') + ' ' + r.y;
    }

    /* The number box for a row, or '' for a recipe that cannot be scaled.
       `data` is extra attribute text, already escaped. The yield goes in the
       box's title and label, never beside the name: "7 Moules serves 4"
       reads as 7 × 4. */
    function boxHtml(url, n, data) {
      var name = title(url);
      var extra = data ? ' ' + data : '';
      if (isBatch(url)) {
        var floor = halfOffered(url) ? '0.5' : '1';
        var makes = RECIPES[url].y ? ', which makes ' + RECIPES[url].y : '';
        return '<input type="number" class="shopping-list-portions" min="' + floor +
          '" max="99" step="' + floor + '" inputmode="decimal" value="' + n + '" ' +
          'data-url="' + esc(url) + '" data-batches' + extra + ' ' +
          'title="' + esc(name + makes) + '" ' +
          'aria-label="' + esc(boxLabel(url) + name + makes) + '">';
      }
      if (!hasPortions(url)) return '';
      var yielded = yieldText(url);
      var relative = yielded ? ', which ' + yielded : '';
      return '<input type="number" class="shopping-list-portions" min="1" max="99" step="1" ' +
        'inputmode="numeric" value="' + n + '" ' +
        'data-url="' + esc(url) + '"' + extra + ' ' +
        'title="' + esc(name + relative) + '" ' +
        'aria-label="portions of ' + esc(name + relative) + '">';
    }

    // A recipe with no portion count adds its ingredients once, and says why.
    function unscalableHtml(url, href) {
      return '<span>' + recipeLink(url, title(url), href) +
        '<span class="shopping-list-yield-missing">' +
        'no serving size — open <code>serves:</code> with a number</span></span>';
    }

    /* One recipe's lines as build() takes them; `recipe` and the four marks
       are #1297's, `rate` #1458's. */
    function entries(url, factor) {
      return ((RECIPES[url] || {}).i || []).map(function (ing) {
        return {
          amount: ing.a, name: ing.n, aisle: ing.s, scale: factor,
          people: !isBatch(url) && hasPortions(url) ? RECIPES[url].p * factor : null,
          recipe: url, parts: ing.pt, fruit: ing.f, count: ing.c, pointer: ing.x,
          rate: ing.r
        };
      });
    }

    // " @ £1.80 a portion" or " @ £4.20 a batch" (#1458), from the recipe as
    // written; '' where nothing is costed.
    function costSuffix(url) {
      if (!options.costUnits) return '';
      var per = isBatch(url) ? 1 : (hasPortions(url) ? RECIPES[url].p : 0);
      var each = foodShoppingList.recipeCost(entries(url, 1), per, options);
      if (!each) return '';
      return ' @ ' + each.text + (isBatch(url) ? ' a batch' : ' a portion');
    }

    // The sentence and its price in one inline box, so the price wraps with it.
    function withCost(url, sentence) {
      var text = costSuffix(url);
      if (!text) return sentence;
      return '<span>' + sentence +
        '<span class="shopping-list-cost">' + esc(text) + '</span></span>';
    }

    function build(list) {
      return foodShoppingList.build(list, options);
    }

    /* "125 g": a row's amount. Written words that are no amount, or none,
       read "some"; a part that did not scale adds "+ some" to what did. */
    function amountText(row) {
      var scaled = (row.totals || []).map(function (t) { return t.text; });
      var loose = row.unquantified || [];
      if (scaled.length) return scaled.join(' + ') + (loose.length ? ' + some' : '');
      var written = loose.map(function (u) { return u.text; }).filter(Boolean);
      return written.length ? written.join(' + ') : 'some';
    }

    // "2 recipes ▾", or "2 ▾" on a phone: a row's breakdown opens from its
    // own button, since a tap on the line ticks it (#1521).
    function fromToggleHtml(row, id, open) {
      var n = row.recipes.length;
      return '<button type="button" class="shopping-list-from-toggle" data-from-toggle="' + esc(row.key) +
        '" aria-expanded="' + open + '" aria-controls="' + id + '" aria-label="' +
        esc('which recipes use ' + row.label) + '">' + n +
        '<span class="shopping-list-from-word">' + (n === 1 ? ' recipe' : ' recipes') + '</span></button>';
    }

    // `listsOf(url)`, if given, names the lists a recipe is cooked from.
    function fromHtml(row, id, open, listsOf) {
      return '<ul class="shopping-list-from" id="' + id + '"' + (open ? '' : ' hidden') + '>' +
        row.recipes.map(function (url) {
          var names = listsOf ? listsOf(url) : [];
          return '<li>' + recipeLink(url) + (names.length ? ' <span class="shopping-list-from-list">' +
            esc(names.join(', ')) + '</span>' : '') + '</li>';
        }).join('') + '</ul>';
    }

    /* Whether a row belongs in "check the cupboard": `spec` is
       _data/food/cupboard.yml, { terms, never }. A term counts as whole
       words, with an s or es after it; any `never` phrase, likewise, rules a
       row out. */
    function cupboardMatcher(spec) {
      var words = function (list) {
        var parts = (list || []).map(function (t) {
          return String(t).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        });
        return parts.length ? new RegExp('(^|[^a-z])(' + parts.join('|') + ')(e?s)?(?![a-z])') : null;
      };
      var yes = words(spec && spec.terms, true);
      var no = words(spec && spec.never);
      return function (row) {
        var name = String(row.label).toLowerCase();
        return !!yes && yes.test(name) && !(no && no.test(name));
      };
    }

    /* The rows `isCupboard` picks, out of their aisles into one group at the
       end, `label`, in the aisles' own alphabetical order. */
    function cupboardLast(aisles, isCupboard, label) {
      var cupboard = [];
      var out = aisles.map(function (aisle) {
        cupboard = cupboard.concat(aisle.items.filter(isCupboard));
        return { key: aisle.key, label: aisle.label, items: aisle.items.filter(function (row) { return !isCupboard(row); }) };
      }).filter(function (aisle) { return aisle.items.length; });
      cupboard.sort(function (x, y) { return String(x.key).localeCompare(String(y.key)); });
      return cupboard.length ? out.concat([{ key: 'cupboard-check', label: label, items: cupboard }]) : out;
    }

    /* The aisles as markup. `ticks` gives each row its box and class (#1457):
       `box(key)` and `rowClass(key)`. `from`, if given, adds each row's
       breakdown: `open(key)` says whether it starts open, and `listsOf`, if
       given, names each recipe's lists in it. The label holds the box, the
       amount and the name, so all three tick the row. */
    function aislesHtml(aisles, ticks, from) {
      var n = 0;
      return aisles.map(function (aisle) {
        return '<section class="shopping-list-aisle">' +
          '<h3 class="shopping-list-aisle-name">' + esc(aisle.label) + '</h3>' +
          '<ul class="shopping-list-items">' +
          aisle.items.map(function (row) {
            var broken = from && row.recipes && row.recipes.length;
            var id = 'shopping-from-' + (n += 1);
            var open = !!(broken && from.open(row.key));
            return '<li class="shopping-list-row' + ticks.rowClass(row.key) + '">' +
              rowLineHtml(row, ticks) + (broken ? fromToggleHtml(row, id, open) : '') + priceHtml(row) +
              (broken ? fromHtml(row, id, open, from.listsOf) : '') + '</li>';
          }).join('') +
          '</ul></section>';
      }).join('');
    }

    function rowLineHtml(row, ticks) {
      return '<label class="shopping-list-line">' + ticks.box(row.key) +
        '<span class="shopping-list-words"><span class="shopping-list-amount">' + esc(amountText(row)) + '</span> ' +
        '<span class="shopping-list-name">' + esc(row.label) + '</span>' +
        (row.aside ? ' <span class="shopping-list-aside">(' + esc(row.aside) + ')</span>' : '') +
        '</span></label>';
    }

    // One price a line: the middle of its range, or "from" what is known.
    function lineMoney(cost) {
      if (cost.partial) return 'from £' + Number(cost.min).toFixed(2);
      return '£' + ((Number(cost.min) + Number(cost.max)) / 2).toFixed(2);
    }

    function priceHtml(row) {
      if (!row.cost || !row.cost.text) return '';
      return '<span class="shopping-list-price">' + esc(lineMoney(row.cost)) + '</span>';
    }

    // A rough figure: whole pounds, or tens from £100, with thousands commas.
    function roughPounds(value) {
      var n = value < 100 ? Math.round(value) : Math.round(value / 10) * 10;
      return '£' + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    /* The shop's one total line: "about £970 (£700–£1,230)", and ", not
       counting 74 unpriced lines" where any could not be priced. */
    function totalLine(sum) {
      var mid = roughPounds((sum.min + sum.max) / 2);
      var lo = roughPounds(sum.min);
      var hi = roughPounds(sum.max);
      var range = lo === hi ? '' : ' (' + lo + '\u2013' + hi + ')';
      var n = sum.unpriced || 0;
      return 'about ' + mid + range +
        (n ? ', not counting ' + n + (n === 1 ? ' unpriced line' : ' unpriced lines') : '');
    }

    /* What the shop comes to (#1458): `text`, and the `sum` that
       shoppingList.drawTotal names the unpriced lines from (#1523). null
       where nothing is costed. */
    function total(rows) {
      var sum = options.costUnits ? foodShoppingList.costTotal(rows) : null;
      if (!sum) return null;
      return { text: totalLine(sum), sum: sum };
    }

    return {
      has: has,
      title: title,
      unitText: unitText, nameHtml: nameHtml, stepCount: stepCount,
      rowCost: rowCost, sumCosts: sumCosts,
      hasPortions: hasPortions, isBatch: isBatch, halfOffered: halfOffered,
      defaultCount: defaultCount, count: count, scale: scale,
      batchCount: batchCount, portionCount: portionCount,
      rowWords: rowWords, rowInner: rowInner, recipeLink: recipeLink,
      boxHtml: boxHtml, unscalableHtml: unscalableHtml, withCost: withCost,
      entries: entries, build: build, aislesHtml: aislesHtml, amountText: amountText,
      cupboardMatcher: cupboardMatcher, cupboardLast: cupboardLast, total: total
    };
  }

  return { create: create };
});
