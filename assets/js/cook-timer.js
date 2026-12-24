/* cook-timer.js
   The methods page's DOM wiring: a protein, a weight and a doneness in; every
   method's temperature and times out. Reads _data/food/cooking_methods.yml
   and _data/food/internal_temperatures.yml, serialised into the page as JSON.
   The arithmetic lives in assets/js/cook-schedule.js (HTF.cookSchedule),
   which must load FIRST (tests/test_site_config.py guards the order). */

(function () {
  "use strict";

  var root = document.querySelector("[data-cook-timer]");
  if (!root) return;

  var CS = window.HTF.cookSchedule;

  var METHODS = JSON.parse(document.getElementById("ct-methods").textContent);
  var TEMPS = JSON.parse(document.getElementById("ct-temps").textContent);

  var els = {
    protein: root.querySelector("#ct-protein"),
    weight: root.querySelector("#ct-weight"),
    // Outside #ct-calculator, so each is hidden on its own for fish.
    weightField: root.querySelector("#ct-weight-field"),
    doneness: root.querySelector("#ct-doneness"),
    donenessField: root.querySelector("#ct-doneness-field"),
    chartLink: root.querySelector("#ct-chart-link"),
    methods: root.querySelector("#ct-method-groups"),
    summary: root.querySelector("#ct-summary"),
    calculator: root.querySelector("#ct-calculator"),
    fish: root.querySelector("#ct-fish-shellfish")
  };

  /* The chosen level, kept across a protein change where the new protein
     has it, so beef rare to lamb stays rare. */
  var chosen = null;

  /* Kitchen Notes builds only locally, so the page names its URL only there
     (MANUAL §2.5); without it a row's name stays plain text. */
  var notesUrl = root.getAttribute("data-kitchen-notes");

  function nameHtml(method) {
    if (!method.name) return "";
    if (!notesUrl || !method.kitchen_note) return method.name;
    return "<a href='" + notesUrl + "#" + method.kitchen_note + "'>" + method.name + "</a>";
  }

  /* One method as a block: outcome, name and oven stages on the left; on the
     right one line per temperature instruction, then the timing lines
     (CS.timingLines). `bird` is the protein key's first word, for a rest
     kept by bird. */
  function methodHtml(method, kg, doneness, all, bird) {
    var oven = [].concat(method.oven).map(function (line) {
      return "<span class='ct-oven-line'>" + CS.keepUnits(line) + "</span>";
    }).join("");
    var temps = (CS.tempLines(TEMPS, method.temp_ref, doneness) || []).map(function (l) {
      return "<span class='ct-temp'>" +
        (l.who ? "<span class='ct-temp-who'>" + l.who + "</span> " : "") +
        (l.act ? "<b class='ct-temp-act'>" + l.act + "</b>" : "") + l.rest +
      "</span>";
    }).join("");
    var lines = CS.timingLines(TEMPS, method, kg, doneness, all, bird);
    var when = lines.join("</span><span class='ct-check'>");
    return "<li class='ct-method'>" +
      "<span class='ct-method-outcome'>" + method.outcome + "</span>" +
      "<span class='ct-method-time'>" + temps +
        "<span class='ct-check'>" + when + "</span>" +
      "</span>" +
      (method.name ? "<span class='ct-method-name'>" + nameHtml(method) + "</span>" : "") +
      "<span class='ct-method-oven'>" + oven + "</span>" +
    "</li>";
  }

  /* A cut group's heading: "name — the cuts it covers", split on the dash. */
  function groupHtml(name) {
    var bits = name.split(" — ");
    return "<h3 class='ct-group-name'><span class='ct-group-title'>" + bits[0] + "</span>" +
      (bits[1] ? "<span class='ct-group-cuts'>" + bits[1] + "</span>" : "") +
    "</h3>";
  }

  function levelButtons(levels) {
    return levels.map(function (l) {
      return "<button type='button' class='ct-level' data-level='" + l + "' aria-pressed='" +
        (l === chosen) + "'>" + CS.levelName(l) + "</button>";
    }).join("");
  }

  /* One button per level the protein has, and none where it has none. */
  function drawDoneness(levels) {
    if (levels.indexOf(chosen) < 0) chosen = levels[0] || null;
    els.donenessField.hidden = !levels.length;
    els.doneness.innerHTML = levelButtons(levels);
  }

  /* The same control again under a group's heading, so the choice stays in
     sight down a long list. Only where the group's own rows answer to it: a
     braise is tender at one temperature whatever is pressed. */
  function groupDonenessHtml(levels, methods) {
    if (!CS.levelsFor(TEMPS, methods).length) return "";
    return "<div class='ct-doneness ct-group-doneness' role='group' aria-label='Doneness'>" +
      "<span class='ct-group-doneness-label'>Doneness</span>" + levelButtons(levels) + "</div>";
  }

  function render() {
    /* The swap first: the fish entry is not in METHODS. */
    var showingFish = els.protein.value === FISH_KEY;
    els.calculator.hidden = showingFish;
    els.weightField.hidden = showingFish;
    els.fish.hidden = !showingFish;
    if (showingFish) {
      els.donenessField.hidden = true;
      els.chartLink.href = "../internal-temperatures/#fish-salmon";
      els.chartLink.textContent = "fish temperature charts \u2192";
      return;
    }

    var protein = METHODS[els.protein.value];
    var bird = els.protein.value.split("_")[0];
    var kg = parseFloat(els.weight.value);

    /* Relative, not root-relative: JS has no `relative_url`. "Chicken (whole)"
       and "Chicken crown" name their charts "chicken". */
    els.chartLink.href = "../internal-temperatures/#" + protein.chart_anchor;
    els.chartLink.textContent = protein.label.replace(/ \(.*\)$| crown$/, "").toLowerCase() +
      " temperature charts \u2192";
    var levels = CS.levelsFor(TEMPS, protein.methods);
    drawDoneness(levels);
    els.methods.innerHTML = "";

    if (!kg || kg <= 0) {
      els.summary.textContent = "Enter a weight to see how long each method takes.";
      return;
    }
    var lo = parseFloat(els.weight.min), hi = parseFloat(els.weight.max);
    if ((isFinite(lo) && kg < lo) || (isFinite(hi) && kg > hi)) {
      els.summary.textContent = "Times are worked out for " + els.weight.min +
        " to " + els.weight.max + " kg.";
      return;
    }
    els.summary.textContent = "";

    /* One section per cut group in the data's order; shortest first within. */
    var ordered = CS.orderMethods(protein.methods, kg, chosen);
    var groups = [];
    protein.methods.forEach(function (m) {
      if (groups.indexOf(m.group) < 0) groups.push(m.group);
    });
    /* `group_notes`: a sentence under a group's heading, keyed by its name. */
    var notes = protein.group_notes || {};
    els.methods.innerHTML = groups.map(function (group) {
      var mine = ordered.filter(function (m) { return m.group === group; });
      var items = mine.map(function (m) {
        return methodHtml(m, kg, chosen, protein.methods, bird);
      }).join("");
      return "<section class='ct-group'>" + groupHtml(group) +
        (notes[group] ? "<p class='ct-group-note'>" + notes[group] + "</p>" : "") +
        groupDonenessHtml(levels, mine) +
        "<ul class='ct-methods'>" + items + "</ul></section>";
    }).join("");
  }

  /* Fish and shellfish are a dropdown entry, not a protein (#412), last in
     the list. The value must never be a key in METHODS. */
  var FISH_KEY = "fish-shellfish";

  CS.proteinOrder(METHODS).forEach(function (key) {
    var opt = document.createElement("option");
    opt.value = key;
    opt.textContent = METHODS[key].label;
    els.protein.appendChild(opt);
  });
  var fish = document.createElement("option");
  fish.value = FISH_KEY;
  fish.textContent = "Fish and shellfish";
  els.protein.appendChild(fish);

  /* ?protein=beef from the charts; ?protein=fish or fish-shellfish (a
     recipe's `cooking_methods:`) is the fish entry. */
  var wanted = (location.search.match(/[?&]protein=([a-z_-]+)/) || [])[1];
  if (wanted === "fish" || wanted === FISH_KEY) els.protein.value = FISH_KEY;
  else if (wanted && METHODS[wanted]) els.protein.value = wanted;

  /* ?weight=5 from a recipe's line under the scaler; still editable. */
  var asked = CS.weightFrom(location.search, parseFloat(els.weight.min), parseFloat(els.weight.max));
  if (asked !== null) els.weight.value = asked;

  /* A level pressed at the top or in a group redraws every control, so focus
     goes back to the same level where it was pressed. */
  root.addEventListener("click", function (e) {
    var b = e.target.closest("button[data-level]");
    if (!b) return;
    var section = b.closest(".ct-group");
    var at = section ? Array.prototype.indexOf.call(els.methods.children, section) : -1;
    chosen = b.getAttribute("data-level");
    render();
    var where = at < 0 ? els.doneness : els.methods.children[at];
    var again = where && where.querySelector("button[data-level='" + chosen + "']");
    if (again) again.focus();
  });
  ["input", "change"].forEach(function (evt) {
    els.protein.addEventListener(evt, render);
    els.weight.addEventListener(evt, render);
  });
  render();
})();
