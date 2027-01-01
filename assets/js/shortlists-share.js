// shortlists-share.js: the menu as a link, and older shortlist links read
// back, as HTF.listsShare. MANUAL §8.9. No DOM and no storage: loaded as a
// <script>, and by require() in the tests.
//
// A menu's link is the menu page's address with `?menu=<its name>`,
// `&names=1` or `0` for whether list names show, and one `&course=<list
// name>:slug,slug` per group, in order. It carries no portions: it is a
// menu, not a shopping list. A list's link is the shortlists page's address
// with `?shortlist=slug,slug`, `&list=<its name>`, `&cook=1,0` for what is
// ticked and, where anything is counted, `&portions=` with `&made=`. An
// older link may carry `shortlist` alone; `?shortlist=1` names no recipes.

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.HTF = root.HTF || {};
    root.HTF.listsShare = factory();
  }
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var SLUG = /^[a-z0-9][a-z0-9-]*$/;

  function decode(text) {
    try {
      return decodeURIComponent(String(text).replace(/\+/g, ' '));
    } catch (e) {
      return String(text);
    }
  }

  // Every key=value of a query, in order: `course` repeats.
  function pairs(query) {
    var text = String(query);
    var from = text.indexOf('?');
    if (from === -1) return [];
    return text.slice(from + 1).replace(/#.*$/, '').split('&').map(function (pair) {
      var eq = pair.indexOf('=');
      return eq === -1 ? null : [decode(pair.slice(0, eq)), decode(pair.slice(eq + 1))];
    }).filter(Boolean);
  }

  function params(query) {
    var out = {};
    pairs(query).forEach(function (pair) { out[pair[0]] = pair[1]; });
    return out;
  }

  function clean(name) {
    return String(name || '').replace(/\s+/g, ' ').trim();
  }

  // `base` is the menu page's address; `courses` are { name, slugs }.
  function menuLink(base, menu, courses) {
    return base + '?menu=' + encodeURIComponent(clean(menu.name)) +
      '&names=' + (menu.show_list_names === false ? '0' : '1') +
      courses.map(function (course) {
        return '&course=' + encodeURIComponent(clean(course.name)) + ':' + course.slugs.join(',');
      }).join('');
  }

  /* A link as { name, show_list_names, courses }, or null when it holds no
     dish. A slug cannot hold a colon, so a course's name ends at its last. */
  function readMenu(query) {
    var name = '';
    var names = true;
    var courses = [];
    pairs(query).forEach(function (pair) {
      if (pair[0] === 'menu') name = clean(pair[1]);
      if (pair[0] === 'names') names = pair[1] !== '0';
      if (pair[0] !== 'course') return;
      var cut = pair[1].lastIndexOf(':');
      var slugs = [];
      pair[1].slice(cut + 1).split(',').forEach(function (raw) {
        var slug = raw.trim().toLowerCase();
        if (SLUG.test(slug) && slugs.indexOf(slug) === -1) slugs.push(slug);
      });
      if (slugs.length) courses.push({ name: cut === -1 ? '' : clean(pair[1].slice(0, cut)), slugs: slugs });
    });
    return courses.length ? { name: name, show_list_names: names, courses: courses } : null;
  }

  // `base` is the shortlists page's address. A crossed-out recipe stays
  // behind; a count goes as it is stored, marked `made`.
  function listLink(base, list) {
    var recipes = list.recipes.filter(function (r) { return r.crossed_out !== true; });
    var counted = recipes.some(function (r) { return r.portions > 0; });
    return base + '?shortlist=' + recipes.map(function (r) { return r.slug; }).join(',') +
      '&list=' + encodeURIComponent(clean(list.name)) +
      '&cook=' + recipes.map(function (r) { return r.cook === true ? 1 : 0; }).join(',') +
      (counted ? '&portions=' + recipes.map(function (r) { return r.portions > 0 ? r.portions : ''; }).join(',') +
        '&made=' + recipes.map(function (r) { return r.portions > 0 ? 1 : 0; }).join(',') : '');
  }

  /* A shortlist link as { name, ticks, items: [{ slug, portions, cooking }] },
     or null when it carries no `shortlist`. `ticks` is whether the link says
     what is ticked to cook. `portions` is null where the link gives none,
     and an item the link marks has `made`. */
  function read(query) {
    var p = params(query);
    if (!Object.prototype.hasOwnProperty.call(p, 'shortlist')) return null;
    var portions = (p.portions || '').split(',');
    var cooking = (p.cook || p.cooking || '').split(',');
    var made = (p.made || '').split(',');
    var items = [];
    if (p.shortlist.trim() !== '1') {
      p.shortlist.split(',').forEach(function (raw, i) {
        var slug = raw.trim().toLowerCase();
        if (!SLUG.test(slug) || items.some(function (item) { return item.slug === slug; })) return;
        var n = Number(portions[i]);
        var item = { slug: slug, portions: portions[i] && isFinite(n) && n > 0 ? n : null,
          cooking: (cooking[i] || '').trim() === '1' };
        if ((made[i] || '').trim() === '1') item.made = true;
        items.push(item);
      });
    }
    var ticks = Object.prototype.hasOwnProperty.call(p, 'cook') || Object.prototype.hasOwnProperty.call(p, 'cooking');
    return { name: clean(p.list), ticks: ticks, items: items };
  }

  return { menuLink: menuLink, readMenu: readMenu, listLink: listLink, read: read };
});
