// The recipe scaler's DOM half (#1005): read the amounts, write them back for
// N people. The arithmetic is assets/js/food-scale.js (HTF.foodScale), tested
// in tests/js/food-scale.test.js; this file holds none of it.
//
// The written amounts are stashed on first run and every redraw scales from
// those; scaling the displayed text would compound. At the recipe's own count,
// metric switch off, the original text goes back byte for byte.
//
// `.ingredient-amount-number` holds a decoration slot and then the amount as
// text. Only the text nodes are read and replaced.
//
// The control ships `hidden` and this reveals it. An empty or half-typed box
// is no change (`input` fires on every keystroke); the box is tidied on the
// way out.
(function () {
  'use strict';

  var HTF = window.HTF;
  if (!HTF || !HTF.foodScale) return;

  var article = document.querySelector('article.recipe');
  if (!article) return;

  var control = article.querySelector('.recipe-scale-controls');
  var input = control && control.querySelector('.recipe-scale-portions');
  var minus = control && control.querySelector('.recipe-scale-minus');
  var plus = control && control.querySelector('.recipe-scale-plus');
  var note = article.querySelector('.recipe-scale-note');
  var whole = !!(control && input && minus && plus && note);

  /* Portions, or the thing made (#1286). A `makes:` recipe's input carries
     `data-made`, the build's reading of that line as JSON, and the box then
     counts the thing made, never portions. What differs between the two is
     the MODE, which is HTF.foodScale's. A `data-made` that cannot be read
     leaves the control hidden; a recipe with no control still gets the
     metric switch, at its own amounts. */
  var word = whole ? control.querySelector('.recipe-scale-word') : null;
  var mode = null;
  if (!whole) {
    mode = null;
  } else if (input.hasAttribute('data-made')) {
    try {
      mode = HTF.foodScale.yieldMode(
        JSON.parse(input.getAttribute('data-made')),
        input.hasAttribute('data-half-recipe'),
        input.hasAttribute('data-half-steps'));
    } catch (e) {
      mode = null;
    }
  } else {
    var people = parseInt(input.getAttribute('data-portions'), 10);
    /* A count of people is offered only if every amount stays measurable
       (HTF.foodScale.fitsAmount). A per-person amount is whole people's worth. */
    if (people > 0) {
      mode = HTF.foodScale.portionsMode(people, function (factor) {
        return original.every(function (amount) {
          if (HTF.foodShoppingList && HTF.foodShoppingList.perPerson(amount)) return true;
          return HTF.foodScale.fitsAmount(amount, factor, words);
        });
      });
    }
  }
  var base = mode ? mode.base : 1;
  // The box counts people, not batches: a per-person amount can be totalled.
  var byPeople = !!mode && !input.hasAttribute('data-made') &&
    !!HTF.foodShoppingList;

  var spans = Array.prototype.slice.call(
    article.querySelectorAll('.ingredient-amount-number')
  );
  var rows = Array.prototype.slice.call(
    article.querySelectorAll('.ingredients li.ingredient')
  );
  if (!spans.length) return;

  function textOf(span) {
    var out = '';
    Array.prototype.forEach.call(span.childNodes, function (node) {
      if (node.nodeType === 3) out += node.nodeValue;
    });
    return out.trim();
  }

  function write(span, text) {
    Array.prototype.slice.call(span.childNodes).forEach(function (node) {
      if (node.nodeType === 3) span.removeChild(node);
    });
    span.appendChild(document.createTextNode(text));
  }

  var original = spans.map(textOf);

  /* Imperial measures in grams and millilitres (MANUAL §8.2), set by
     ingredient-units.js through HTF.recipeScale. Off: as written. */
  var metric = false;

  /* The word lists are the build's: _layouts/recipe.html joins each with `|`
     onto the control. Absent, a list is empty. */
  function listFrom(attribute) {
    return ((control && control.getAttribute(attribute)) || '').split('|')
      .map(function (word) { return word.trim(); })
      .filter(function (word) { return word !== ''; });
  }

  var words = {
    halfStep: listFrom('data-half-step-measures'),
    // Measures stepped to the nearest quarter (#1297).
    quarterStep: listFrom('data-quarter-step-measures'),
    trailing: listFrom('data-trailing')
  };

  /* When a counted ingredient comes down to exactly one, the noun in its ITEM
     goes singular (#1286, HTF.foodScale.singularItem). Only the item's first
     text node is written, and its written value is stashed so the recipe's
     own count puts back what the recipe said. An item that opens with a link
     has no such node and is left alone. */
  var singulars = {};
  try {
    singulars = JSON.parse((control && control.getAttribute('data-singulars')) || '{}') || {};
  } catch (e) {
    singulars = {};
  }
  // The reverse, one becoming several: HTF.foodScale.pluralItem.
  var countNouns = listFrom('data-count-nouns');

  // A line's tick box (ingredient-ticks.js) is never its text.
  function isTick(node) {
    return node.classList && node.classList.contains('ingredient-tick');
  }

  function itemNodeFor(span) {
    var row = span.closest ? span.closest('li.ingredient') : null;
    if (!row) return null;
    for (var i = 0; i < row.childNodes.length; i += 1) {
      var node = row.childNodes[i];
      if (node.nodeType === 3) {
        if (node.nodeValue.trim() !== '') return node;
      } else if (node.nodeType === 1 && !isTick(node)) {
        var cls = ' ' + (node.className || '') + ' ';
        if (cls.indexOf(' ingredient-amount ') === -1) return null;
      }
    }
    return null;
  }

  var items = spans.map(function (span) {
    var node = itemNodeFor(span);
    return { node: node, written: node ? node.nodeValue : '' };
  });

  /* A line's note may give a second amount ("or 4 tsp ground coriander"),
     which moves with the line (HTF.foodScale.scaleSecondAmounts). Each text
     node of the row's annotation is stashed as written. */
  var notes = spans.map(function (span) {
    var row = span.closest ? span.closest('li.ingredient') : null;
    var found = [];
    if (!row) return found;
    Array.prototype.forEach.call(
      row.querySelectorAll('.ingredient-annotation'), function (el) {
        Array.prototype.forEach.call(el.childNodes, function (node) {
          if (node.nodeType === 3 && node.nodeValue.trim() !== '') {
            found.push({ node: node, written: node.nodeValue });
          }
        });
      });
    return found;
  });

  /* A row with no amount: the measure may open the item's own text ("a
     handful of fresh parsley"). `leadFor` finds the row's first text, only if
     it is a bare text node directly inside the <li>; that one node is the
     only thing written, and its original value is stashed. */
  function leadFor(row) {
    for (var i = 0; i < row.childNodes.length; i += 1) {
      var node = row.childNodes[i];
      if (node.nodeType === 3) {
        if (node.nodeValue.trim() !== '') return node;
      } else if (node.nodeType === 1 && !isTick(node)) {
        return null;
      }
    }
    return null;
  }

  var bare = rows.filter(function (row) {
    return !row.querySelector('.ingredient-amount-number');
  }).map(function (row) {
    var lead = leadFor(row);
    return { row: row, lead: lead, written: lead ? lead.nodeValue : '' };
  });

  /** The ingredient's own name: the row's text with its amount and its note
      taken out, then cut down to the ingredient by HTF.foodScale.noteName --
      "fresh flat-leaf parsley", not "fresh flat-leaf parsley, chopped". For
      the note under the control, not for anything else. */
  function nameFor(row) {
    var copy = row.cloneNode(true);
    Array.prototype.slice.call(
      copy.querySelectorAll('.ingredient-amount, .ingredient-annotation')
    ).forEach(function (el) { el.parentNode.removeChild(el); });
    return HTF.foodScale.noteName(copy.textContent, words);
  }

  var last = base;
  // Told the number after every redraw: recipe-lists.js saves it to a list.
  var listeners = [];

  function put(field, value) {
    if (field !== document.activeElement) field.value = value;
  }

  function apply(wanted) {
    var n = mode ? mode.clamp(wanted) : base;
    var factor = n / base;
    var still = [];
    var options = { halfStep: words.halfStep, quarterStep: words.quarterStep,
      trailing: words.trailing, metric: metric };

    spans.forEach(function (span, index) {
      var item = items[index];
      if (item.node) item.node.nodeValue = item.written;
      notes[index].forEach(function (said) { said.node.nodeValue = said.written; });
      if (n === base) {
        write(span, metric && HTF.foodScale.hasMetric(original[index])
          ? HTF.foodScale.scaleAmount(original[index], 1, options).text
          : original[index]);
        return;
      }
      // "250 g per person" for n people is n people's worth (#1481).
      var each = byPeople && HTF.foodShoppingList.perPerson(original[index]);
      var result = each
        ? HTF.foodScale.scaleAmount(each, n, options)
        : HTF.foodScale.scaleAmount(original[index], factor, options);
      write(span, result.text);
      if (item.node) {
        var said = item.written;
        if (result.one) {
          said = HTF.foodScale.singularItem(said, singulars);
        } else if (result.many) {
          said = HTF.foodScale.pluralItem(said, countNouns);
        }
        // "…mixed with 90 ml water": the second amount moves with the first.
        if (!each) said = HTF.foodScale.scaleSecondAmounts(said, factor, options);
        item.node.nodeValue = said;
      }
      if (!each) {
        notes[index].forEach(function (note) {
          note.node.nodeValue = HTF.foodScale.scaleSecondAmounts(note.written, factor, options);
        });
      }
      if (!result.scaled) {
        var row = span.closest ? span.closest('li.ingredient') : null;
        if (row) still.push(nameFor(row));
      }
    });

    /* An ingredient with no amount is as written, unless its text opens with
       a countable by-eye measure, which scales in place. The name for the
       note is taken after the text is put back. */
    bare.forEach(function (item) {
      if (item.lead) item.lead.nodeValue = item.written;
      if (n === base) return;
      var result = item.lead
        ? HTF.foodScale.scaleLeadingMeasure(item.written, factor, words)
        : { scaled: false };
      if (result.scaled) {
        item.lead.nodeValue = result.text;
      } else {
        still.push(nameFor(item.row));
      }
    });

    last = n;
    if (!mode) return;
    put(input, mode.box(n));
    listeners.forEach(function (fn) { fn(n); });
    /* The word after the box agrees with the number in it -- "1 waffle",
       "2 × 8-inch cakes", "2 litres". Portions returns null: that word is the
       markup's and never changes. */
    var said = mode.word(n);
    if (word && said !== null) word.textContent = said;

    /* "(Not scaled: salt, black pepper)" (#1088): parenthesised, no full stop,
       commas between the names. `noteName` cuts each name at its first comma,
       so no name holds one. A name is listed once. */
    var named = still.filter(function (name, index) {
      return name !== '' && still.indexOf(name) === index;
    });
    if (n !== base && named.length) {
      note.textContent = '(Not scaled: ' + named.join(', ') + ')';
      note.hidden = false;
    } else {
      note.hidden = true;
    }
  }

  function pending(box) {
    var n = parseFloat(box.value);
    return box.value.trim() === '' || !isFinite(n) || n <= 0;
  }

  function redraw() {
    if (pending(input)) return;
    apply(parseFloat(input.value));
  }

  function settle() {
    input.value = mode.box(last);
  }

  function step(delta) {
    return function () { apply(mode.step(last, delta)); };
  }

  HTF.recipeScale = {
    imperial: original.some(HTF.foodScale.isImperial),
    setMetric: function (on) {
      metric = !!on;
      apply(last);
    },
    /* For a list's portions (#1521): what the box counts (`made`: the things
       a `makes:` recipe makes, `base` of them to one batch), and a way to set
       it and hear it change. `scales` is false where there is no box. */
    scales: !!mode,
    made: !!(whole && input.hasAttribute('data-made')),
    base: base,
    set: function (n) { if (mode) apply(n); },
    onChange: function (fn) { listeners.push(fn); }
  };

  if (!mode) return;
  input.value = mode.box(base);
  control.hidden = false;

  input.addEventListener('input', redraw);
  input.addEventListener('change', settle);
  input.addEventListener('blur', settle);
  minus.addEventListener('click', step(-1));
  plus.addEventListener('click', step(1));
})();
