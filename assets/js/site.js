/* Navigation, header state, reveals. The 3D scene lives in world.js. */
(function () {
  "use strict";
  var header = document.getElementById("site-header");
  var toggle = document.getElementById("nav-toggle");
  var mobileNav = document.getElementById("mobile-nav");

  function onScroll() { header.classList.toggle("scrolled", window.scrollY > 24); }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  function setNav(open) {
    toggle.setAttribute("aria-expanded", String(open));
    mobileNav.hidden = !open;
  }
  toggle.addEventListener("click", function () { setNav(toggle.getAttribute("aria-expanded") !== "true"); });
  mobileNav.addEventListener("click", function (e) { if (e.target.tagName === "A") setNav(false); });

  var targets = document.querySelectorAll(".card, .lens-stack, .summit-stack, .block-head, .app-card, .app-index a, .beta-card, .package, .service-card, .proof, .contact .display-md, .contact-grid, .facts");
  var params = new URLSearchParams(location.search);
  var shot = params.get("shot");
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (shot === null && !reduced && "IntersectionObserver" in window) {
    targets.forEach(function (el) { el.classList.add("reveal"); });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) { entry.target.classList.add("in"); io.unobserve(entry.target); }
      });
    }, { rootMargin: "0px 0px -10% 0px", threshold: 0.05 });
    targets.forEach(function (el) { io.observe(el); });
    document.querySelectorAll(".featured-grid, .package-grid, .beta-grid, .service-grid, .app-index").forEach(function (grid) {
      Array.prototype.forEach.call(grid.children, function (child, i) { child.style.transitionDelay = Math.min(i * 50, 300) + "ms"; });
    });
  }

  // ?shot=0.42 jumps to that fraction of the page (headless screenshots).
  if (shot !== null) {
    document.documentElement.style.scrollBehavior = "auto";
    var go = function () {
      var max = document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo(0, Math.round(parseFloat(shot) * max));
    };
    go();
    window.addEventListener("load", go);
  }
})();
