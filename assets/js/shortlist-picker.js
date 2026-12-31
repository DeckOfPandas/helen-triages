// shortlist-picker.js: every food `.btn-shortlist`, the picker it opens, and
// the two links that count lists (#1603). MANUAL §8.9. The lists are
// HTF.lists; the words are HTF.listsView's; the markup is
// _includes/shortlist-picker.html's.
//
// - A button reads "+ shortlist", or a tick and a list's name or "2 lists", and opens
//   the picker: a tick per list, a "cook" tick beside each list the recipe
//   is on, a box to name a new list (made with this recipe on it) and the
//   way to the shortlists page. With no lists yet, that box holds
//   "Shortlist", selected, so it can be typed over or taken as it is.
// - the tick and the count go in the header and "see shortlists (n)" beside a
//   recipe page's button, both only while there is a list.
// - Buttons ship `hidden` and are revealed here: a control that silently
//   fails is worse than none. `data-portions` on a button is what a recipe
//   starts at on a list.

(function () {
  'use strict';

  var HTF = window.HTF;
  if (!HTF || !HTF.lists || !HTF.listsView) return;

  var lists = HTF.lists;
  var V = HTF.listsView;
  var live = document.querySelector('[data-shortlist-live]');

  // A link made before the shortlists page, `food/?shortlist=…`, opens
  // there: shown, and kept only on "keep these". `?shortlist=1`, this
  // browser's own list, opens the lists.
  var sent = (/[?&]shortlist=([^&#]*)/.exec(location.search) || [])[1];
  if (live && sent !== undefined && location.pathname === live.getAttribute('data-index-url')) {
    location.replace(live.getAttribute('data-shortlists-url') + (sent === '1' ? '' : location.search));
    return;
  }

  function all(selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  }

  function controls() {
    return all('.btn-shortlist[data-shortlist-key]');
  }

  function announce(text) {
    if (!live) return;
    live.textContent = '';
    setTimeout(function () { live.textContent = text; }, 50);
  }

  function slugOf(btn) {
    return lists.slugOf(btn.getAttribute('data-shortlist-key'));
  }

  function titleOf(btn) {
    return btn.getAttribute('data-shortlist-title') || 'this recipe';
  }

  // What a button puts on a list: the recipe, its name and where it starts.
  function recipeOf(btn) {
    return { slug: slugOf(btn), title: btn.getAttribute('data-shortlist-title') || '',
      portions: Number(btn.getAttribute('data-portions')) || 1 };
  }

  // --- painting ----------------------------------------------------------------

  function paint(btn) {
    var names = lists.listsWith(slugOf(btn));
    var words = V.buttonWords(names);
    btn.textContent = '';
    var word = document.createElement('span');
    word.className = 'btn-shortlist-word';
    word.textContent = words.word;
    // A list's name is shown as written, not in the button's capitals.
    word.classList.toggle('is-name', words.name);
    btn.appendChild(word);
    btn.classList.toggle('is-on', words.on);
    var title = titleOf(btn);
    btn.setAttribute('aria-label', names.length
      ? title + ', on ' + words.word + ': choose lists' : 'shortlist ' + title);
    btn.setAttribute('aria-haspopup', 'true');
    if (!btn.hasAttribute('aria-expanded')) btn.setAttribute('aria-expanded', 'false');
  }

  // The header's link, made once and only on a page of the food site proper:
  // a page that belongs to neither site (about) shows both doors and no lists.
  var headerLink = null;
  function paintLinks() {
    var count = lists.all().length;
    var template = document.getElementById('shortlists-header-template');
    var about = document.querySelector('.site-header:not(.site-neutral) .site-about-link');
    if (!headerLink && template && template.content && about) {
      headerLink = template.content.firstElementChild.cloneNode(true);
      about.parentNode.insertBefore(headerLink, about.nextSibling);
    }
    if (headerLink) {
      headerLink.querySelector('[data-shortlists-count]').textContent = V.headerText(count);
      headerLink.setAttribute('aria-label', V.headerLabel(count));
      headerLink.hidden = !count;
    }
    all('[data-see-shortlists]').forEach(function (link) {
      link.textContent = V.seeText(count);
      link.hidden = !count;
    });
  }

  function repaint() {
    controls().forEach(paint);
    paintLinks();
    if (picker && !picker.hidden) fillPicker();
  }

  // --- the picker ----------------------------------------------------------------
  // One element for the page, cloned from the template and placed under
  // whichever button opened it.

  var template = document.getElementById('shortlist-picker-template');
  var picker = null;
  var openFor = null;
  var form, input, problem, seeAll;

  function sayProblem(text) {
    problem.textContent = text;
    problem.hidden = !text;
  }

  function buildPicker() {
    if (!template || !template.content) return false;
    picker = template.content.firstElementChild.cloneNode(true);
    picker.hidden = true;
    form = picker.querySelector('.shortlist-picker-form');
    input = picker.querySelector('.shortlist-picker-name');
    problem = picker.querySelector('.shortlists-name-problem');
    seeAll = picker.querySelector('.shortlist-picker-see');
    input.maxLength = lists.NAME_MAX;

    picker.querySelector('.shortlist-picker-lists').addEventListener('change', function (ev) {
      var box = ev.target;
      var name = box.getAttribute('data-list');
      if (!openFor || !name) return;
      if (box.hasAttribute('data-cook')) {
        lists.setCook(name, slugOf(openFor), box.checked);
        announce(box.checked ? 'Ticked to cook on ' + name + '.' : 'No longer ticked to cook on ' + name + '.');
      } else if (box.checked) {
        lists.add(name, recipeOf(openFor));
        announce('Added to ' + name + '.');
      } else {
        lists.drop(name, slugOf(openFor));
        announce('Taken off ' + name + '.');
      }
    });

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (!openFor) return;
      var made = lists.create(input.value);
      sayProblem(made.error === 'clash' ? V.nameProblemText('clash', lists.core.cleanName(input.value)) : '');
      if (made.error) { input.focus(); return; }
      lists.add(made.name, recipeOf(openFor));
      input.value = '';
      announce('Made ' + made.name + ', with ' + titleOf(openFor) + ' on it.');
    });

    // On the document: Safari leaves focus on the page when a label is tapped.
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape' || picker.hidden) return;
      ev.preventDefault();
      closePicker(true);
    });

    document.body.appendChild(picker);
    return true;
  }

  function tick(name, checked, cook, label) {
    var box = document.createElement('input');
    box.type = 'checkbox';
    box.setAttribute('data-list', name);
    if (cook) box.setAttribute('data-cook', '');
    box.checked = checked;
    box.setAttribute('aria-label', label);
    return box;
  }

  // Redrawn whole, so a box that had focus gets it back.
  function fillPicker() {
    var slug = slugOf(openFor);
    var title = titleOf(openFor);
    var ul = picker.querySelector('.shortlist-picker-lists');
    var active = document.activeElement;
    var focused = ul.contains(active)
      ? (active.hasAttribute('data-cook') ? 'cook|' : 'on|') + active.getAttribute('data-list') : '';
    ul.textContent = '';
    ul.hidden = seeAll.hidden = !lists.all().length;
    lists.all().forEach(function (list) {
      var on = list.recipes.filter(function (r) { return r.slug === slug; })[0];
      var li = document.createElement('li');
      li.className = 'shortlist-picker-list';
      var label = document.createElement('label');
      label.className = 'shortlist-picker-on';
      var box = tick(list.name, !!on, false, title + ' on ' + list.name);
      var name = document.createElement('span');
      name.className = 'shortlist-list-name';
      name.textContent = list.name;
      label.appendChild(box);
      label.appendChild(name);
      li.appendChild(label);
      // A crossed-out recipe is not cooked, so it offers no "cook".
      if (on && on.crossed_out !== true) {
        var cookLabel = document.createElement('label');
        cookLabel.className = 'shortlist-picker-cook shortlists-label';
        var cook = tick(list.name, on.cook === true, true, 'cook ' + title + ', on ' + list.name);
        cookLabel.appendChild(cook);
        cookLabel.appendChild(document.createTextNode('cook'));
        li.appendChild(cookLabel);
        if (focused === 'cook|' + list.name) cook.focus();
      }
      ul.appendChild(li);
      if (focused === 'on|' + list.name) box.focus();
    });
  }

  // Under the button, right edges level, kept on screen.
  function place() {
    var rect = openFor.getBoundingClientRect();
    var width = picker.offsetWidth;
    var gutter = 8;
    var left = Math.max(gutter, Math.min(rect.right - width, document.documentElement.clientWidth - width - gutter));
    picker.style.left = (left + window.pageXOffset) + 'px';
    picker.style.top = (rect.bottom + window.pageYOffset + 6) + 'px';
  }

  function openPicker(btn) {
    if (!picker && !buildPicker()) return;
    if (openFor) closePicker(false);
    openFor = btn;
    btn.setAttribute('aria-expanded', 'true');
    picker.setAttribute('aria-label', 'shortlists for ' + titleOf(btn));
    var first = !lists.all().length;
    input.value = first ? lists.FIRST_LIST : '';
    sayProblem('');
    fillPicker();
    picker.hidden = false;
    place();
    (picker.querySelector('input[type="checkbox"]') || input).focus({ preventScroll: true });
    if (first) input.select();
  }

  function closePicker(refocus) {
    if (!picker || picker.hidden) return;
    picker.hidden = true;
    var btn = openFor;
    openFor = null;
    if (btn) {
      btn.setAttribute('aria-expanded', 'false');
      if (refocus) btn.focus();
    }
  }

  // --- a press -------------------------------------------------------------------

  function press(btn) {
    if (openFor === btn) closePicker(false);
    else openPicker(btn);
  }

  // For buttons a script draws after load: clicks reach them already,
  // through the document.
  HTF.shortlistPicker = {
    paint: function (root) {
      all('.btn-shortlist[data-shortlist-key]', root).forEach(function (btn) {
        paint(btn);
        btn.hidden = false;
      });
    }
  };

  function wire() {
    controls().forEach(function (btn) {
      paint(btn);
      btn.hidden = false;
    });
    paintLinks();

    document.addEventListener('click', function (ev) {
      var target = ev.target;
      var btn = target.closest && target.closest('.btn-shortlist[data-shortlist-key]');
      if (btn) {
        ev.preventDefault();
        press(btn);
        return;
      }
      if (picker && !picker.hidden && !picker.contains(target)) closePicker(false);
    });

    document.addEventListener('focusin', function (ev) {
      if (!picker || picker.hidden) return;
      if (picker.contains(ev.target) || ev.target === openFor) return;
      closePicker(false);
    });

    window.addEventListener('resize', function () {
      if (picker && !picker.hidden) place();
    });

    // A recipe brought over from the single shortlist came without its name:
    // this page's buttons name the ones it shows.
    if (lists.all().length) {
      var titles = {};
      controls().forEach(function (btn) {
        titles[slugOf(btn)] = btn.getAttribute('data-shortlist-title') || '';
      });
      lists.fillTitles(function (slug) {
        return Object.prototype.hasOwnProperty.call(titles, slug) ? titles[slug] : '';
      });
    }

    // Every change to the lists, on this page or (storage) in another tab.
    document.addEventListener('htf:lists-change', repaint);
    window.addEventListener('storage', function (ev) {
      if (ev.key && !lists.owns(ev.key)) return;
      lists.refresh();
      repaint();
    });

    // Back from another page, which may have changed the lists.
    window.addEventListener('pageshow', function (ev) {
      if (!ev.persisted) return;
      lists.refresh();
      repaint();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wire);
  } else {
    wire();
  }
})();
