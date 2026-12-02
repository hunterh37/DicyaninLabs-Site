/* Reveals, chapter index, marquee, cursor, lead form. The 3D scene lives in world.js. */
(function () {
  "use strict";
  var params = new URLSearchParams(location.search);
  var shot = params.get("shot");
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Reveals
  var targets = document.querySelectorAll(".rv, .rv-lines");
  if (shot !== null || reduced || !("IntersectionObserver" in window)) {
    targets.forEach(function (el) { el.classList.add("in"); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
      });
    }, { rootMargin: "0px 0px -12% 0px", threshold: 0.05 });
    targets.forEach(function (el) { io.observe(el); });
    document.querySelectorAll(".rows").forEach(function (g) {
      Array.prototype.forEach.call(g.children, function (c, i) { c.style.transitionDelay = Math.min(i * 60, 300) + "ms"; });
    });
  }

  // Chapter index, readout, marquee
  var chapters = Array.prototype.slice.call(document.querySelectorAll("[data-chapter]"));
  var links = Array.prototype.slice.call(document.querySelectorAll("#index a"));
  var chapterEl = document.getElementById("chapter");
  var pctEl = document.getElementById("pct");
  var bands = Array.prototype.slice.call(document.querySelectorAll(".band div"));
  var root = document.documentElement;
  var last = "";
  function onScroll() {
    var vh = window.innerHeight, y = window.scrollY;
    var max = Math.max(1, root.scrollHeight - vh);
    var p = Math.min(1, Math.max(0, y / max));
    root.style.setProperty("--p", p.toFixed(4));
    pctEl.textContent = ("00" + Math.round(p * 100)).slice(-3);
    var name = chapters[0].dataset.chapter;
    for (var i = 0; i < chapters.length; i++) {
      if (chapters[i].getBoundingClientRect().top < vh * 0.5) name = chapters[i].dataset.chapter;
    }
    if (name !== last) {
      last = name; chapterEl.textContent = name;
      links.forEach(function (a) { a.classList.toggle("on", a.dataset.for === name); });
    }
    bands.forEach(function (b) {
      var r = b.parentNode.getBoundingClientRect();
      b.style.transform = "translate3d(" + ((r.top - vh) * parseFloat(b.dataset.speed || "-0.3")).toFixed(1) + "px,0,0)";
    });
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  onScroll();

  // Cursor
  var cur = document.getElementById("cursor");
  if (cur && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    var cx = 0, cy = 0, tx = 0, ty = 0, live = false;
    window.addEventListener("pointermove", function (e) {
      tx = e.clientX; ty = e.clientY;
      if (!live) { live = true; cx = tx; cy = ty; cur.classList.add("on"); tick(); }
      var t = e.target;
      cur.classList.toggle("hot", !!(t.closest && t.closest("a, button")));
    }, { passive: true });
    document.addEventListener("pointerleave", function () { cur.classList.remove("on"); live = false; });
    var tick = function () {
      if (!live) return;
      cx += (tx - cx) * 0.22; cy += (ty - cy) * 0.22;
      cur.style.transform = "translate3d(" + cx.toFixed(1) + "px," + cy.toFixed(1) + "px,0)";
      requestAnimationFrame(tick);
    };
  }

  // ?shot=0.42 jumps to that fraction of the page (headless screenshots).
  if (shot !== null) {
    root.style.scrollBehavior = "auto";
    var go = function () {
      var max = root.scrollHeight - window.innerHeight;
      window.scrollTo(0, Math.round(parseFloat(shot) * max));
    };
    go();
    window.addEventListener("load", go);
  }
})();

// Lead form: submit via FormSubmit AJAX, inline status.
(() => {
  const f = document.getElementById("lead-form");
  if (!f) return;
  const st = f.querySelector(".form-status"), btn = f.querySelector("button");
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (f._honey.value) return;
    btn.disabled = true; st.className = "form-status"; st.textContent = "Sending...";
    try {
      const r = await fetch(f.action.replace("formsubmit.co/", "formsubmit.co/ajax/"), {
        method: "POST", headers: { Accept: "application/json" }, body: new FormData(f) });
      if (!r.ok) throw 0;
      f.reset(); st.textContent = "Sent. Reply within two business days.";
    } catch {
      st.className = "form-status err"; st.textContent = "Send failed. Message on LinkedIn or X.";
    } finally { btn.disabled = false; }
  });
})();
