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
     edge: to the minute under 30, where 5 minutes is a large share of the
     cook (a venison loin's 7–10), and to 5 minutes above, where the rates
     are estimates. */
  function round5(mins) {
    return mins < 30 ? Math.round(mins) : Math.round(mins / 5) * 5;
  }

  /* Compact on purpose: "4h50m", "2h", "10m" (DECISIONS §14). */
  function hhmm(mins) {
    mins = round5(mins);
    var h = Math.floor(mins / 60), m = mins % 60;
    if (!h) return m + "m";
    if (!m) return h + "h";
    return h + "h" + m + "m";
  }

  /* The weight a link asks for (?weight=5), or null: missing, not a plain
     number, or outside the box's own min and max. */
  function weightFrom(search, min, max) {
    var found = /[?&]weight=(\d+(?:\.\d+)?)(?:&|$)/.exec(search || "");
    if (!found) return null;
    var kg = parseFloat(found[1]);
    return kg >= min && kg <= max ? kg : null;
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

  /* The level a by_doneness row times this doneness by: the level itself,
     or the nearest lower level it has, so a check comes early rather than
     late; its first level if none is lower. */
  function levelUsed(method, doneness) {
    var bd = method.by_doneness, at = LEVELS.indexOf(doneness), best = null;
    Object.keys(bd).forEach(function (name) {
      var i = LEVELS.indexOf(name);
      if (i <= at && (best === null || i > LEVELS.indexOf(best))) best = name;
    });
    return best || Object.keys(bd)[0];
  }

  function levelRate(method, doneness) {
    return method.by_doneness[levelUsed(method, doneness)];
  }

  /* A relative row's multiplier on its base: "Add ~10%" is 1.1. */
  function relativeMult(method) {
    var pct = /add ~?(\d+)%/i.exec(method.relative_to || "");
    return pct ? 1 + parseInt(pct[1], 10) / 100 : 1;
  }

  /* The level a row's total is for, where that is not the level chosen: a
     by_doneness row borrowing a lower level's rate, or a row whose only
     sourced total is `total_for` (pork leg, fresh ham: well done). Null
     where the total is the chosen level's. */
  function totalFor(method, doneness, all) {
    if (!doneness) return null;
    if (method.shape === "relative") {
      var base = baseFor(method, all);
      return base ? totalFor(base, doneness, all) : null;
    }
    var level = method.shape === "by_doneness" ? levelUsed(method, doneness) : method.total_for;
    return level && level !== doneness ? level : null;
  }

  /* The first `rate` row in the same group: what a `relative` row borrows. */
  function baseFor(method, all) {
    for (var i = 0; i < all.length; i++) {
      if (all[i].group === method.group && all[i].shape === "rate") return all[i];
    }
    return null;
  }

  /* A rate's minutes at a weight: per kg, plus flat_add on the shortest
     time and flat_add_max, where there is one, on the longest. */
  function rateMinutes(r, kg) {
    return {
      lo: r.rate_min * kg + (r.flat_add || 0),
      hi: r.rate_max * kg + (r.flat_add_max || r.flat_add || 0)
    };
  }

  /* A jointed row's times, one per part in its `parts` order: a rate at its
     weight_share of the bird, a fixed total, or lead_min–lead_max on top of
     the part before it. Each carries its check (check_from, else three
     quarters of a rate part's shortest time), `when`, `aside` and whether
     its own confidence is low. */
  function partTimes(method, kg, doneness, all) {
    if (method.shape !== "parts") return null;
    var out = [];
    method.parts.forEach(function (p) {
      var lo, hi, check = p.check_from || null;
      if (p.rate_min) {
        var m = rateMinutes(p, kg * (p.weight_share || 1));
        lo = m.lo; hi = m.hi;
        if (!check) check = lo * 0.75;
      } else if (p.total_min) {
        lo = p.total_min; hi = p.total_max || p.total_min;
      } else {
        var prev = out[out.length - 1];
        lo = prev.lo + p.lead_min; hi = prev.hi + (p.lead_max || p.lead_min);
      }
      out.push({ part: p.part, when: p.when || "", lo: lo, hi: hi, check: check,
                 aside: p.aside || "", rough: p.confidence === "low" });
    });
    return out;
  }

  /* { ok, lo, hi } for the whole cook, then_ minutes included, and
     mainLo, the shortest time before the then_ minutes. A jointed row's is
     its longest part. `disputed` and any unknown shape decline: no
     confident number from a row with none. */
  function resolve(method, kg, doneness, all) {
    var s = method.shape, lo, hi;

    if (s === "parts") {
      var ps = partTimes(method, kg, doneness, all);
      lo = Math.max.apply(null, ps.map(function (p) { return p.lo; }));
      hi = Math.max.apply(null, ps.map(function (p) { return p.hi; }));
      return { ok: true, lo: lo, hi: hi, mainLo: lo };
    } else if (s === "rate" || s === "by_doneness") {
      var m = rateMinutes(s === "rate" ? method : levelRate(method, doneness), kg);
      lo = m.lo;
      hi = m.hi;
    } else if (s === "total") {
      lo = method.total_min;
      hi = method.total_max;
    } else if (s === "relative") {
      var base = baseFor(method, all);
      if (!base) return { ok: false };
      var mult = relativeMult(method);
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

  /* Minutes to start checking at: a jointed row's first part's check, the
     row's own check_from or check_from_per_kg, a relative row's base's own
     check times its multiplier, else three quarters of the shortest main
     cook. Null where the row declines. */
  function checkFrom(method, kg, doneness, all) {
    if (method.shape === "parts") return partTimes(method, kg, doneness, all)[0].check;
    if (method.check_from) return method.check_from;
    if (method.check_from_per_kg) return method.check_from_per_kg * kg;
    if (method.shape === "relative") {
      var base = baseFor(method, all);
      if (base && (base.check_from || base.check_from_per_kg)) {
        return checkFrom(base, kg, doneness, all) * relativeMult(method);
      }
    }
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
    var leg = n.leg || n.thigh;
    var legLine = leg && { who: "leg", act: "out at " + leg.at_least + "°C or more",
                           rest: ", best " + degrees(leg.best) };
    if (n.breast) {
      return [{ who: "breast", act: "out at " + degrees(n.breast.out_at[c]),
                rest: " → rest to " + degrees(n.breast.rests_to) }, legLine];
    }
    if (leg) return [legLine];
    if (Array.isArray(n.rests_to)) {
      // `held`: below 70°C the breast is safe only once it has been held there.
      return [{ who: "", act: "out at " + degrees(n.out_at[c]),
                rest: " → rest to " + degrees(n.rests_to) + (n.held ? ", " + n.held : "") }];
    }
    var out = n.out_at[c] && n.out_at[c][doneness];
    if (!out) {
      return [{ who: "", act: "", rest: "not advised for " + levelName(doneness).toLowerCase() }];
    }
    var finishes = ((temps.cookings || {})[c] || {}).finishes;
    return [{
      who: "", act: "out at " + degrees(out),
      rest: (finishes ? " → finishes at " : " → rest to ") + degrees(n.rests_to[doneness])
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

  /* A row's rest in minutes, [lo, hi], from its temperature node's `rest`:
     one figure or pair, or a map by way of cooking or by bird. A jointed
     row's is its breast's. Null where nothing is sourced. */
  function restFor(temps, ref, bird) {
    if (ref && typeof ref === "object") ref = ref.breast;
    var hit = lookup(temps, ref);
    var r = hit && hit.node.rest;
    if (r && !Array.isArray(r) && typeof r === "object") {
      r = (hit.cooking && r[hit.cooking] !== undefined) ? r[hit.cooking] : r[bird];
    }
    if (r === undefined || r === null) return null;
    return Array.isArray(r) ? r : [r, r];
  }

  /* "rest 15–20m", "rest 10m": a rest is short, so it reads in minutes. A
     rest of 0 is a joint carved as it comes out: "carve at once". */
  function restText(pair) {
    if (pair[1] === 0) return "carve at once";
    return "rest " + (pair[0] === pair[1] ? pair[0] : pair[0] + "–" + pair[1]) + "m";
  }

  /* A range as HTML that may break only at its dash. */
  function spanHtml(lo, hi) {
    return span(lo, hi).split(" – ").map(function (half) {
      return "<span class='ct-t'>" + half + "</span>";
    }).join(" – ");
  }

  /* A range and its unit never part: "20–30 min", "4.5–5 kg". A word joiner
     after a range's dash stops a break there. */
  function keepUnits(text) {
    return String(text).replace(/(\d)–(\d)/g, "$1–\u2060$2")
      .replace(/(\d) (mins?|hrs?|hours?|kg|g)\b/g, "$1\u00a0$2");
  }

  /* The timing's separator: the space before the dot cannot break, so a
     wrapped line ends with the dot and the next starts with the item. */
  var DOT = "\u00a0· ";

  /* A row's timing as HTML lines: when to start checking, the cooking time
     ("in all", or "for well done" where that is the only total), the rest,
     and "rough guide" where the timing's confidence is low; a jointed row a
     line per part, the rest on its first; then any weight-band note. */
  function timingLines(temps, method, kg, doneness, all, bird) {
    var checking = function (mins) {
      return "start checking at <span class='ct-t'>" + hhmm(mins) + "</span>";
    };
    var about = function (lo, hi, level) {
      return "<span class='ct-t'>about " + spanHtml(lo, hi) +
        (level ? " for " + levelName(level).toLowerCase() : " in all") + "</span>";
    };
    var rest = restFor(temps, method.temp_ref, bird);
    var restBit = rest ? "<span class='ct-t'>" + restText(rest) + "</span>" : "";
    var rough = method.confidence === "low" ? "<span class='ct-t'>rough guide</span>" : "";
    var parts = partTimes(method, kg, doneness, all);
    var lines;
    if (parts) {
      lines = parts.map(function (p, i) {
        return p.part + ": " + [p.when, p.check === null ? "" : checking(p.check),
          about(p.lo, p.hi) + (p.aside ? ", " + p.aside : ""),
          i === 0 ? restBit : "", (p.rough || rough) ? "<span class='ct-t'>rough guide</span>" : ""].filter(Boolean).join(DOT);
      });
    } else {
      var check = checkFrom(method, kg, doneness, all);
      var r = resolve(method, kg, doneness, all);
      lines = [check === null ? "no reliable time yet" + DOT + "go by the probe"
        : [checking(check), r.ok ? about(r.lo, r.hi, totalFor(method, doneness, all)) : "",
           restBit, rough].filter(Boolean).join(DOT)];
    }
    var band = bandNote(method, kg);
    if (band) lines.push(keepUnits(band));
    return lines;
  }

  /* "timing measured on 4.5–6.5 kg birds" where the weight is outside the
     band a row's timing was measured on; null inside it, or with no band. */
  function bandNote(method, kg) {
    if (!method.measured_on) return null;
    if (kg >= method.weight_min && kg <= method.weight_max) return null;
    return "timing measured on " + method.measured_on;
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
    bandNote: bandNote,
    totalFor: totalFor,
    restFor: restFor,
    restText: restText,
    timingLines: timingLines,
    keepUnits: keepUnits,
    levelsFor: levelsFor,
    proteinOrder: proteinOrder,
    weightFrom: weightFrom
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.HTF = root.HTF || {};
    root.HTF.cookSchedule = api;
  }
})(typeof window !== 'undefined' ? window : this);
