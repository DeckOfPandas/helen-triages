// =============================================================================
// SEASON — what is in season when, and what a heart's pop-up says. No DOM:
// filters.js and season-hearts.js are the wiring (MANUAL §7.1). Loaded before
// both, and by require() in tests/js/season.test.js.
//
// A food's `months` is twelve letters, January first: F fresh, S good but from
// storage, `.` neither. `best` is its strongest verdict in each month, and
// `weeks` its [verdict, line] for each of 52 weeks. A month here is 0 to 11.
// =============================================================================
(function (root) {
  'use strict';

  var NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  var MONTHS = NAMES.map(function (name) { return name.slice(0, 3).toLowerCase(); });

  // PLACEHOLDERS: written for the mock-up, and Helen's to rule on.
  var WORDS = {
    link: function (name) { return 'All about ' + name; },
    fresh: function (runs) { return 'In season ' + runs + '.'; },
    stored: function (runs) { return 'From storage. Fresh ' + runs + '.'; }
  };

  var DAY = 24 * 60 * 60 * 1000;

  function monthIndex(id) {
    return MONTHS.indexOf(id);
  }

  // Today in the UK, wherever the reader and their clock are.
  function ukToday(now) {
    var parts = {};
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/London', year: 'numeric', month: 'numeric', day: 'numeric'
    }).formatToParts(now || new Date()).forEach(function (part) {
      parts[part.type] = Number(part.value);
    });
    var start = Date.UTC(parts.year, 0, 1);
    return {
      month: parts.month - 1,
      dayOfYear: Math.round((Date.UTC(parts.year, parts.month - 1, parts.day) - start) / DAY) + 1,
      daysInYear: Math.round((Date.UTC(parts.year + 1, 0, 1) - start) / DAY)
    };
  }

  // Week n starts on day 7(n-1)+1, and week 52 takes the days left over.
  function weekOf(dayOfYear) {
    return Math.min(52, Math.floor((dayOfYear - 1) / 7) + 1);
  }

  function isInSeason(food, month) {
    var letter = food && food.months.charAt(month);
    return letter === 'F' || letter === 'S';
  }

  // Is a recipe led by these foods in season? `data` is #season-foods.
  function leadsInSeason(leads, month, allYearToo, data) {
    return (leads || []).some(function (slug) {
      return isInSeason(data.foods[slug], month) ||
        (!!allYearToo && data.allYear.indexOf(slug) !== -1);
    });
  }

  // "May to October", reading round the new year. Two runs join with "and".
  function freshRuns(months) {
    var fresh = function (m) { return months.charAt((m + 12) % 12) === 'F'; };
    var runs = [];
    for (var m = 0; m < 12; m++) {
      if (!fresh(m) || fresh(m - 1)) continue;
      var end = m;
      while (fresh(end + 1)) end++;
      runs.push(end === m ? NAMES[m] : NAMES[m] + ' to ' + NAMES[end % 12]);
    }
    return runs.length ? runs.join(' and ') : 'all year';
  }

  function question(food, month, today) {
    return 'Is it ' + food.name + (today && month === today.month ? ' yet?' : ' in ' + NAMES[month] + '?');
  }

  // Everything the pop-up says. This week speaks for the current month, unless
  // the food has not started yet or its weeks did not load: a heart beside
  // "NO" looks like a bug, so there the month speaks for itself.
  function answer(food, month, today, weeks) {
    var week = month === today.month && weeks && weeks[weekOf(today.dayOfYear) - 1];
    if (week && week[0] !== 'NO' && week[0] !== 'NEARLY') {
      return {
        question: question(food, month, today),
        verdict: week[0],
        line: week[1],
        hand: (today.dayOfYear - 1) / today.daysInYear * 360
      };
    }
    var say = food.months.charAt(month) === 'S' ? WORDS.stored : WORDS.fresh;
    return {
      question: question(food, month, null),
      verdict: food.best[month],
      line: say(freshRuns(food.months)),
      hand: month * 30 + 15
    };
  }

  // One segment of the dial, centred on 0 0: month `m`, from 12 o'clock.
  function segmentPath(m, inner, outer) {
    function point(radius, degrees) {
      var a = degrees * Math.PI / 180;
      return (radius * Math.sin(a)).toFixed(2) + ' ' + (-radius * Math.cos(a)).toFixed(2);
    }
    var from = m * 30;
    var to = from + 30;
    return 'M' + point(outer, from) + 'A' + outer + ' ' + outer + ' 0 0 1 ' + point(outer, to) +
      'L' + point(inner, to) + 'A' + inner + ' ' + inner + ' 0 0 0 ' + point(inner, from) + 'Z';
  }

  var api = {
    NAMES: NAMES,
    MONTHS: MONTHS,
    WORDS: WORDS,
    monthIndex: monthIndex,
    ukToday: ukToday,
    weekOf: weekOf,
    isInSeason: isInSeason,
    leadsInSeason: leadsInSeason,
    freshRuns: freshRuns,
    question: question,
    answer: answer,
    segmentPath: segmentPath
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.HTF = root.HTF || {};
    root.HTF.season = api;
  }
})(typeof window !== 'undefined' ? window : this);
