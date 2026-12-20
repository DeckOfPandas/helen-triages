// cook-schedule.js
// The arithmetic behind the methods page, no DOM. Nothing here reads the
// clock, the page or the data files: every impure thing is a parameter, which
// is what lets tests/js/cook-schedule.test.js call it directly. cook-timer.js
// owns everything DOM-shaped.
//
// One file, two loaders: a plain <script> before cook-timer.js (attaching to
// window.HTF), and require() in Node.
(function (root) {
  'use strict';

  /* --- formatting ---------------------------------------------------------
     Minutes are the working unit throughout and only become a figure at the
     edge. Five-minute granularity: the rates are estimates. */
  function round5(mins) {
    return Math.round(mins / 5) * 5;
  }

  /* Compact on purpose: "4h50m", "2h", "10m" (DECISIONS §14). */
  function hhmm(mins) {
    mins = round5(mins);
    var h = Math.floor(mins / 60), m = mins % 60;
    if (!h) return m + "m";
    if (!m) return h + "h";
    return h + "h" + m + "m";
  }

  /* Compared AFTER rounding: 95 and 97 minutes are one answer. An en dash
     with a space each side, which is the string cook-timer.js splits on. */
  function span(lo, hi) {
    return round5(lo) === round5(hi)
      ? hhmm(lo) : hhmm(lo) + " – " + hhmm(hi);
  }

  /* "42–44°C", "68°C", "70°C+": a pair from internal_temperatures.yml. */
  function degrees(pair) {
    if (pair[1] === null || pair[1] === undefined) return pair[0] + "°C+";
    if (pair[0] === pair[1]) return pair[0] + "°C";
    return pair[0] + "–" + pair[1] + "°C";
  }

  /* --- resolving a method to minutes -------------------------------------- */

  var LEVELS = ["blue", "rare", "medium_rare", "medium", "medium_well", "well_done"];

  /* A by_doneness row's rate for this level, or the nearest lower level it
     has, so a check comes early rather than late; its first level if none
     is lower. */
  function levelRate(method, doneness) {
    var bd = method.by_doneness, at = LEVELS.indexOf(doneness), best = null;
    Object.keys(bd).forEach(function (name) {
      var i = LEVELS.indexOf(name);
      if (i <= at && (best === null || i > LEVELS.indexOf(best))) best = name;
    });
    return bd[best || Object.keys(bd)[0]];
  }

  /* The first `rate` row in the same group: what a `relative` row borrows. */
  function baseFor(method, all) {
    for (var i = 0; i < all.length; i++) {
      if (all[i].group === method.group && all[i].shape === "rate") return all[i];
    }
    return null;
  }

  /* { ok, lo, hi } for the whole cook, then_ minutes included, and
     mainLo, the shortest time before the then_ minutes. `disputed` and any
     unknown shape decline: no confident number from a row with none. */
  function resolve(method, kg, doneness, all) {
    var s = method.shape, lo, hi;

    if (s === "rate" || s === "by_doneness") {
      var r = s === "rate" ? method : levelRate(method, doneness);
      lo = r.rate_min * kg + (r.flat_add || 0);
      hi = r.rate_max * kg + (r.flat_add_max || r.flat_add || 0);
    } else if (s === "total") {
      lo = method.total_min;
      hi = method.total_max;
    } else if (s === "relative") {
      var base = baseFor(method, all);
      if (!base) return { ok: false };
      var pct = /add ~?(\d+)%/i.exec(method.relative_to || "");
      var mult = pct ? 1 + parseInt(pct[1], 10) / 100 : 1;
      var b = resolve(base, kg, doneness, all);
      return { ok: true, lo: b.lo * mult, hi: b.hi * mult, mainLo: b.mainLo * mult };
    } else {
      return { ok: false };
    }

    return {
      ok: true,
      mainLo: lo,
      lo: lo + (method.then_min || 0),
      hi: hi + (method.then_max || method.then_min || 0)
    };
  }

  /* A jointed row's times, one per part: the timed part (check_part) takes
     the row's own resolve(); the part that goes in first (lead_part) takes
     the same plus its head start, lead_min to lead_max. Null otherwise. */
  function partTimes(method, kg, doneness, all) {
    if (!method.lead_part) return null;
    var r = resolve(method, kg, doneness, all);
    if (!r.ok) return null;
    return [
      { part: method.check_part, lo: r.lo, hi: r.hi },
      { part: method.lead_part, lo: r.lo + method.lead_min, hi: r.hi + (method.lead_max || method.lead_min) }
    ];
  }

  /* Minutes to start checking at: the row's own check_from or
     check_from_per_kg, else three quarters of the shortest main cook. Null
     where the row declines. */
  function checkFrom(method, kg, doneness, all) {
    if (method.check_from) return method.check_from;
    if (method.check_from_per_kg) return method.check_from_per_kg * kg;
    var r = resolve(method, kg, doneness, all);
    return r.ok ? r.mainLo * 0.75 : null;
  }

  /* Shortest first, by lower bound; rows that decline sort last. Returns a
     new array. */
  function orderMethods(methods, kg, doneness) {
    return methods.slice().sort(function (a, b) {
      var ra = resolve(a, kg, doneness, methods);
      var rb = resolve(b, kg, doneness, methods);
      if (ra.ok !== rb.ok) return ra.ok ? -1 : 1;
      if (!ra.ok) return a.name.localeCompare(b.name);
      return ra.lo - rb.lo;
    });
  }

  /* --- temperatures --------------------------------------------------------
     `temps` is the parsed internal_temperatures.yml, passed in. A ref is a
     dot-path to a node, optionally ending in a way of cooking. */
  function lookup(temps, ref) {
    if (!ref) return null;
    var node = temps, cooking = null, keys = ref.split(".");
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (node && node[k] !== undefined && k !== "out_at") { node = node[k]; continue; }
      var outAt = node && (node.out_at || (node.breast && node.breast.out_at));
      if (i === keys.length - 1 && outAt && outAt[k] !== undefined) { cooking = k; break; }
      return null;
    }
    return { node: node, cooking: cooking };
  }

  /* "medium_rare" as a reader sees it: "Medium rare". */
  function levelName(level) {
    var s = level.replace(/_/g, " ");
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  /* A row's refs as a list: one ref, or a map of parts cooked apart
     ({breast: ref, leg: ref}). */
  function refsOf(ref) {
    if (!ref || typeof ref === "string") return [ref];
    return Object.keys(ref).map(function (k) { return ref[k]; });
  }

  /* A method's temperature lines, each a whole instruction in three parts:
     who it is for ("breast"), what to act on ("out at 68°C", drawn bold),
     and the rest of the sentence, which carries its own leading separator.
     A map of parts gives each part's lines, named by its key, and every one
     opens "out at": a part cooked on its own comes out at its figure. */
  function tempLines(temps, ref, doneness) {
    if (ref && typeof ref === "object") {
      var parts = [];
      Object.keys(ref).forEach(function (part) {
        (tempLines(temps, ref[part], doneness) || []).forEach(function (l) {
          parts.push({ who: l.who || part, act: l.act.replace(/^tender at /, "out at "), rest: l.rest });
        });
      });
      return parts;
    }
    if (!ref) return [{ who: "", act: "", rest: "until fork-tender" }];
    var hit = lookup(temps, ref);
    if (!hit) return null;
    var n = hit.node, c = hit.cooking;
    if (n.tender) return [{ who: "", act: "tender at " + degrees(n.tender), rest: "" }];
    if (n.thigh) {
      return [{ who: "thigh", act: "out at " + n.thigh.at_least + "°C or more",
                rest: ", best " + degrees(n.thigh.best) }];
    }
    if (n.breast) {
      return [
        { who: "breast", act: "out at " + degrees(n.breast.out_at[c]),
          rest: " → rest to " + degrees(n.breast.rests_to) },
        { who: "leg", act: "out at " + n.leg.at_least + "°C or more", rest: "" }
      ];
    }
    if (Array.isArray(n.rests_to)) {
      return [{ who: "", act: "out at " + degrees(n.out_at[c]),
                rest: " → rest to " + degrees(n.rests_to) }];
    }
    var out = n.out_at[c] && n.out_at[c][doneness];
    if (!out) {
      return [{ who: "", act: "", rest: "not advised for " + levelName(doneness).toLowerCase() }];
    }
    return [{
      who: "", act: "out at " + degrees(out),
      rest: (c === "low_then_blast" ? " → finishes at " : " → rest to ") + degrees(n.rests_to[doneness])
    }];
  }

  /* The doneness levels a protein's methods offer, in the data's order:
     the union of every level map its refs reach. Empty for a protein with
     none, which then shows no buttons. */
  function levelsFor(temps, methods) {
    var seen = [];
    methods.forEach(function (m) {
      refsOf(m.temp_ref).forEach(function (ref) {
        var hit = lookup(temps, ref);
        var rt = hit && hit.node.rests_to;
        if (!rt || Array.isArray(rt)) return;
        Object.keys(rt).forEach(function (l) { if (seen.indexOf(l) < 0) seen.push(l); });
      });
    });
    return seen;
  }

  /* Alphabetical by the label you read. */
  function proteinOrder(methodsByKey) {
    return Object.keys(methodsByKey).sort(function (a, b) {
      return methodsByKey[a].label.localeCompare(methodsByKey[b].label);
    });
  }

  var api = {
    round5: round5,
    hhmm: hhmm,
    span: span,
    degrees: degrees,
    baseFor: baseFor,
    resolve: resolve,
    checkFrom: checkFrom,
    orderMethods: orderMethods,
    lookup: lookup,
    levelName: levelName,
    tempLines: tempLines,
    partTimes: partTimes,
    levelsFor: levelsFor,
    proteinOrder: proteinOrder
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.HTF = root.HTF || {};
    root.HTF.cookSchedule = api;
  }
})(typeof window !== 'undefined' ? window : this);
