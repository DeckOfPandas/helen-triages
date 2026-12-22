// brine-calculator.js
// The equilibrium brine on Kitchen Notes: salt = (meat + water) × target %.
// The formula and its worked example are in the page's own text; this only
// adds the calculator under them. One file, two loaders: a plain <script>
// (attaching to window.HTF), and require() in Node for its test.
(function (root) {
  'use strict';

  /* Grams of salt, in half-gram steps: kg of meat, litres of water (as kg),
     and the target as a percentage. Null for anything that isn't a positive
     amount. */
  function saltGrams(meatKg, waterL, pct) {
    var total = meatKg + waterL;
    if (!(meatKg >= 0) || !(waterL >= 0) || !(total > 0) || !(pct > 0)) return null;
    return Math.round(total * pct * 10 * 2) / 2;
  }

  /* "112.5 g", or "90 g" for a whole number. */
  function grams(g) {
    return (g % 1 ? g.toFixed(1) : String(g)) + " g";
  }

  var api = { saltGrams: saltGrams, grams: grams };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
    return;
  }
  root.HTF = root.HTF || {};
  root.HTF.brine = api;

  var form = root.document && root.document.querySelector("[data-brine-calculator]");
  if (!form) return;
  var out = form.querySelector("[data-brine-salt]");
  function num(name) { return parseFloat(form.querySelector("[name=" + name + "]").value); }
  function update() {
    var g = saltGrams(num("meat"), num("water"), num("pct"));
    out.textContent = g === null ? "Enter the meat, the water and a target." : grams(g) + " of salt";
  }
  form.hidden = false;
  form.addEventListener("input", update);
  form.addEventListener("submit", function (e) { e.preventDefault(); });
  update();
})(typeof window !== 'undefined' ? window : this);
