// =============================================================================
// SEASON HEARTS — the heart on each ingredient in season in the pressed month,
// and the pop-up it opens (MANUAL §7.1). season.js decides and words it all;
// filters.js calls paint() on every update.
//
// A mouse resting on a heart opens it, and leaving closes it. A press, a tap
// or a key pins it, until the heart is pressed again, the × or Escape. One is
// open at a time, and a pinned one is never displaced by a passing mouse.
// =============================================================================
(function () {
  'use strict';

  var HTF = window.HTF;
  var Season = HTF.season;
  var source = document.getElementById('season-foods');
  var cardTemplate = document.getElementById('season-card');
  var heartTemplate = document.getElementById('season-heart-button');
  if (!source || !cardTemplate || !heartTemplate) return;

  var OPEN_AFTER = 200;
  var CLOSE_AFTER = 250;
  var SVG = 'http://www.w3.org/2000/svg';
  var PHONE = window.matchMedia('(max-width: 600px)');

  var data = JSON.parse(source.textContent);
  var pills = Array.prototype.slice.call(
    document.querySelectorAll('.recipe-list .ingredient-pill[data-food]'));
  var month = -1;
  var weeks = null;
  var asked = false;

  var open = null;      // { heart, card, pinned }
  var timer = null;

  // The weeks and the card's two faces, once a month is first pressed.
  function fetchOnce() {
    if (asked) return;
    asked = true;
    HTF.fetchJson(source.dataset.weeks, function (json) {
      weeks = json;
      if (open) fill(open.card, open.heart);
    });
    if (document.fonts && document.fonts.load) {
      // A face that will not load leaves the card in its fallback.
      ['400 20px Anton', '700 14px "Atkinson Hyperlegible Next"'].forEach(function (face) {
        document.fonts.load(face).catch(function (error) {
          console.warn('season-hearts.js: could not load ' + face + ' — ' + error.message);
        });
      });
    }
  }

  // --- The hearts --------------------------------------------------------------
  function paint(newMonth) {
    close();
    if (newMonth !== -1) fetchOnce();
    if (newMonth !== month) {
      month = newMonth;
      var today = Season.ukToday();
      pills.forEach(function (pill) {
        var food = data.foods[pill.dataset.food];
        var heart = pill.querySelector('.season-heart');
        var on = month !== -1 && Season.isInSeason(food, month);
        pill.classList.toggle('ingredient-pill--in-season', on);
        if (!on) {
          if (heart) heart.remove();
          return;
        }
        if (!heart) heart = addHeart(pill);
        heart.setAttribute('aria-label', Season.question(food, month, today));
      });
    }
    reach();
  }

  function addHeart(pill) {
    var heart = heartTemplate.content.firstElementChild.cloneNode(true);
    heart.addEventListener('click', function () { press(heart); });
    heart.addEventListener('pointerenter', function (event) {
      if (event.pointerType !== 'mouse') return;
      if (open && open.heart === heart) { stay(); return; }
      if (open && open.pinned) return;
      later(function () { show(heart, false); }, OPEN_AFTER);
    });
    heart.addEventListener('pointerleave', leave);
    pill.insertBefore(heart, pill.querySelector('.ingredient-word'));
    return heart;
  }

  // A row's line is clamped, so a heart past the cut is not on screen and must
  // not take the keyboard either.
  function reach() {
    pills.forEach(function (pill) {
      var heart = pill.querySelector('.season-heart');
      var line = pill.closest('.ingredient-list');
      if (!heart || !line.offsetParent) return;
      heart.inert = heart.getBoundingClientRect().top + 16 > line.getBoundingClientRect().bottom;
    });
  }

  // --- Opening and closing -----------------------------------------------------
  function stay() {
    clearTimeout(timer);
    timer = null;
  }

  function later(act, wait) {
    stay();
    timer = setTimeout(act, wait);
  }

  function leave(event) {
    if (event.pointerType !== 'mouse') return;
    stay();
    if (open && !open.pinned) later(close, CLOSE_AFTER);
  }

  function press(heart) {
    stay();
    if (!open || open.heart !== heart) show(heart, true);
    else if (open.pinned) close();
    else open.pinned = true;
  }

  function show(heart, pinned) {
    close();
    var card = cardTemplate.content.firstElementChild.cloneNode(true);
    open = { heart: heart, card: card, pinned: pinned };
    fill(card, heart);
    card.addEventListener('pointerenter', stay);
    card.addEventListener('pointerleave', leave);
    card.querySelector('.season-card-close').addEventListener('click', close);
    card.addEventListener('keydown', function (event) {
      // Back out to the heart, which the card follows in the tab order.
      if (event.key === 'Tab' && event.shiftKey && event.target === card.querySelector('a')) {
        event.preventDefault();
        heart.focus();
      }
    });
    heart.setAttribute('aria-expanded', 'true');
    heart.closest('.ingredient-list').insertAdjacentElement('afterend', card);
    place();
  }

  function close() {
    stay();
    if (!open) return;
    var was = open;
    open = null;
    var held = was.card.contains(document.activeElement);
    was.card.remove();
    was.heart.setAttribute('aria-expanded', 'false');
    if (held) was.heart.focus();
  }

  document.addEventListener('keydown', function (event) {
    if (!open) return;
    if (event.key === 'Escape') {
      close();
    } else if (event.key === 'Tab' && !event.shiftKey && document.activeElement === open.heart) {
      event.preventDefault();
      open.card.querySelector('a').focus();
    }
  });

  window.addEventListener('resize', function () {
    reach();
    if (open) place();
  });

  // --- What the card says, and where it sits -----------------------------------
  function fill(card, heart) {
    var slug = heart.closest('.ingredient-pill').dataset.food;
    var food = data.foods[slug];
    var said = Season.answer(food, month, Season.ukToday(), weeks && weeks[slug]);
    card.style.setProperty('--food', food.colour);
    card.setAttribute('aria-label', said.question);
    card.querySelector('.season-card-ask').textContent = said.question;
    card.querySelector('.season-card-verdict').textContent = said.verdict + '.';
    card.querySelector('.season-card-line').textContent = said.line;
    card.querySelector('.season-card-link').href = source.dataset.site + slug + '/';
    card.querySelector('.season-card-link-words').textContent = Season.WORDS.link(food.name);
    dial(card.querySelector('.season-card-dial'), food, said.hand);
  }

  function draw(parent, tag, attributes, text) {
    var node = document.createElementNS(SVG, tag);
    Object.keys(attributes).forEach(function (name) { node.setAttribute(name, attributes[name]); });
    if (text) node.textContent = text;
    parent.appendChild(node);
  }

  function dial(svg, food, hand) {
    svg.textContent = '';
    Season.NAMES.forEach(function (name, m) {
      var letter = food.months.charAt(m);
      var kind = letter === 'F' ? 'fresh' : letter === 'S' ? 'stored' : 'off';
      draw(svg, 'path', { d: Season.segmentPath(m, 22.5, 41.5), 'class': 'season-dial-' + kind });
      var angle = (m * 30 + 15) * Math.PI / 180;
      draw(svg, 'text', {
        x: (49 * Math.sin(angle)).toFixed(2),
        y: (-49 * Math.cos(angle)).toFixed(2),
        'class': 'season-dial-letter' + (m === month ? ' season-dial-letter--now' : '')
      }, name.charAt(0));
    });
    draw(svg, 'line', {
      x1: 0, y1: -18, x2: 0, y2: -45, transform: 'rotate(' + hand.toFixed(2) + ')', 'class': 'season-dial-hand'
    });
  }

  // Under the heart with the notch on it, and above where the screen ends
  // first. On a phone it keeps to the column; wider, it may use the margin.
  function place() {
    var card = open.card;
    var row = card.offsetParent.getBoundingClientRect();
    var mark = open.heart.querySelector('svg').getBoundingClientRect();
    var centre = mark.left + mark.width / 2 - row.left;
    var width = card.offsetWidth;
    var least = PHONE.matches ? 0 : 8 - row.left;
    var most = (PHONE.matches ? row.width : document.documentElement.clientWidth - 8 - row.left) - width;
    var left = Math.max(least, Math.min(centre - 28, most));
    var above = mark.bottom + 9 + card.offsetHeight > window.innerHeight &&
      mark.top - 9 - card.offsetHeight > 0;
    card.classList.toggle('season-card--above', above);
    card.style.left = left + 'px';
    card.style.top = (above ? mark.top - 9 - card.offsetHeight : mark.bottom + 9) - row.top + 'px';
    card.style.setProperty('--notch', Math.max(16, Math.min(centre - left, width - 16)) + 'px');
  }

  HTF.seasonHearts = { data: data, paint: paint };
})();
