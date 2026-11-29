/* Launch film runtime (browser side).
 *
 * build.mjs compiles every scene into a flat list of primitive tweens in Node, so this file only
 * turns that list into ONE paused GSAP timeline, synchronously at load:
 *   - every tween is a fromTo; per (selector, property) the tweens form a non-overlapping chain;
 *   - only the earliest tween of a chain renders immediately (it defines the pre-animation state),
 *     later ones use immediateRender:false, so random-order seeking gives identical frames;
 *   - no callbacks, no clocks, no randomness here (all seeded randomness happens in Node).
 * Spec record: { s: selector, p: property, f: from, t: to, a: at (s), d: duration (s), e: ease }
 */
(function () {
  "use strict";
  var EPS = 1e-6;

  // Spring ease: k stiffness, c damping, m mass, normalised over `span` seconds.
  function springEase(k, c, m, span) {
    var w = Math.sqrt(k / m), z = c / (2 * Math.sqrt(k * m)), T = span || 1.2;
    return function (p) {
      var t = p * T, x;
      if (z < 1) {
        var wd = w * Math.sqrt(1 - z * z);
        x = 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t));
      } else if (z === 1) {
        x = 1 - Math.exp(-w * t) * (1 + w * t);
      } else {
        var r1 = -w * (z - Math.sqrt(z * z - 1)), r2 = -w * (z + Math.sqrt(z * z - 1));
        x = 1 - (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1);
      }
      return p >= 1 ? 1 : x;
    };
  }

  // Geometric interpolation of a scale between S0 and S1 = S0·r: a linear tween S0→S1 driven by
  // this ease follows S(p) = S0·r^E(p), i.e. the camera moves uniformly in log-scale.
  function logScaleEase(base, r) {
    var E = gsap.parseEase(base || "sine.inOut");
    if (Math.abs(r - 1) < 1e-9) return E;
    return function (p) { return (Math.pow(r, E(p)) - 1) / (r - 1); };
  }

  function resolveEase(e) {
    if (!e) return "none";
    if (typeof e === "string") return e;
    if (e.fn === "spring") return springEase(e.k, e.c, e.m, e.span);
    if (e.fn === "logScale") return logScaleEase(e.base, e.r);
    return "none";
  }

  function vars(p, v) { var o = {}; o[p] = v; return o; }

  function buildTimeline(specs) {
    var tl = gsap.timeline({ paused: true });
    var chains = {}, order = [];
    for (var i = 0; i < specs.length; i++) {
      var sp = specs[i], key = sp.s + "|" + sp.p;
      if (!chains[key]) { chains[key] = []; order.push(key); }
      chains[key].push(sp);
    }
    var overlaps = 0;
    for (var j = 0; j < order.length; j++) {
      var chain = chains[order[j]];
      chain.sort(function (a, b) { return a.a - b.a; });
      for (var n = 0; n < chain.length; n++) {
        var c = chain[n];
        if (n > 0 && c.a < chain[n - 1].a + chain[n - 1].d - EPS) overlaps++;
        var to = vars(c.p, c.t);
        to.duration = Math.max(c.d, 0.001);
        to.ease = resolveEase(c.e);
        to.immediateRender = n === 0;
        to.overwrite = false;
        tl.fromTo(c.s, vars(c.p, c.f), to, c.a);
      }
    }
    if (overlaps) console.warn("[launch-film] " + overlaps + " overlapping tweens on the same property");
    return tl;
  }

  // The composition registers the timeline itself (inline script), so `hyperframes lint` sees it.
  window.LaunchFilm = { buildTimeline: buildTimeline, springEase: springEase, logScaleEase: logScaleEase };
})();
