// menu-page.js: food/menu.html, a menu someone sent (#1603). MANUAL §8.9.
// The link is the menu (HTF.listsShare.readMenu): this file draws its card
// and keeps nothing, so it never reads or writes storage. A dish this site
// does not have is named from its slug and links nowhere.

(function () {
  'use strict';

  var HTF = window.HTF;
  var page = document.querySelector('[data-menu-page]');
  var none = document.querySelector('[data-menu-none]');
  if (!HTF || !HTF.listsShare || !page || !none) return;

  var esc = HTF.escapeHtml;
  var menu = HTF.listsShare.readMenu(location.search);
  if (!menu) {
    none.hidden = false;
    return;
  }

  var recipes = {};
  try {
    recipes = JSON.parse(document.getElementById('menu-recipes').textContent) || {};
  } catch (e) {
    console.warn('menu-page.js: could not parse #menu-recipes — ' + e.message);
  }

  function dish(slug) {
    var known = Object.prototype.hasOwnProperty.call(recipes, slug) ? recipes[slug] : null;
    if (!known) return '<li>' + esc(slug.replace(/-/g, ' ')) + '</li>';
    return '<li><a href="' + esc(known[1]) + '">' + esc(known[0]) + '</a></li>';
  }

  var nameEl = page.querySelector('[data-menu-name]');
  nameEl.textContent = menu.name;
  nameEl.hidden = !menu.name;
  if (menu.name) document.title = menu.name + ' · ' + document.title;

  page.querySelector('[data-menu-dishes]').innerHTML = menu.courses.map(function (course, i) {
    return (i ? '<p class="shortlists-menu-dot" aria-hidden="true">·</p>' : '') +
      (menu.show_list_names && course.name ? '<p class="shortlists-menu-course">' + esc(course.name) + '</p>' : '') +
      '<ul class="shortlists-menu-dishes">' + course.slugs.map(dish).join('') + '</ul>';
  }).join('');

  // "copy link", where the browser can: the address bar holds it either way.
  var copy = page.querySelector('[data-menu-copy]');
  var live = document.querySelector('[data-menu-live]');
  if (copy && navigator.clipboard && navigator.clipboard.writeText) {
    copy.hidden = false;
    copy.addEventListener('click', function () {
      navigator.clipboard.writeText(location.href).then(function () {
        copy.textContent = 'copied';
        copy.classList.add('is-copied');
        if (live) live.textContent = 'Link copied.';
        setTimeout(function () {
          copy.textContent = 'copy link';
          copy.classList.remove('is-copied');
        }, 1500);
      }, function () {
        if (live) live.textContent = 'Copying was refused here. The link is in the address bar.';
      });
    });
  }

  page.hidden = false;
})();
