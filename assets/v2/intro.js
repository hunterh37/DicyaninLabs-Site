/* Load intro: "DICYANIN LABS" wordmark holds, glitches (RGB split, slice shifts, ordered dither),
   then breaks into particles that blow away and reveal the hero. Skipped for ?shot and reduced motion. */
(function () {
  "use strict";
  var params = new URLSearchParams(location.search);
  if (params.has("shot") || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var hero = document.querySelector(".hero-in");
  if (!hero) return;
  hero.classList.remove("rv-lines");
  document.body.classList.add("intro");

  var cv = document.createElement("canvas");
  cv.className = "intro-cv"; cv.setAttribute("aria-hidden", "true");
  document.body.appendChild(cv);
  var ctx = cv.getContext("2d");
  var dpr = Math.min(window.devicePixelRatio || 1, 2), W = 0, H = 0;
  var src = document.createElement("canvas"), sctx = src.getContext("2d", { willReadFrequently: true });
  var TEXT = "DICYANIN LABS", fontPx = 0, parts = null, t0 = 0, done = false;
  var BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

  function size() {
    W = Math.floor(innerWidth * dpr); H = Math.floor(innerHeight * dpr);
    cv.width = W; cv.height = H; src.width = W; src.height = H;
    fontPx = Math.min(W * 0.11, H * 0.22);
    sctx.clearRect(0, 0, W, H);
    sctx.fillStyle = "#fff"; sctx.textAlign = "center"; sctx.textBaseline = "middle";
    sctx.font = "800 " + fontPx + "px Archivo, 'Arial Black', sans-serif";
    try { sctx.font = "800 " + fontPx + "px Archivo"; sctx.fontStretch = "expanded"; } catch (e) {}
    var w = sctx.measureText(TEXT).width;
    if (w > W * 0.9) { fontPx *= (W * 0.9) / w; sctx.font = "800 " + fontPx + "px Archivo, 'Arial Black', sans-serif"; }
    sctx.fillText(TEXT, W / 2, H / 2);
    parts = null;
  }

  function buildParticles() {
    var step = Math.max(2, Math.round(3 * dpr)), img = sctx.getImageData(0, 0, W, H).data, out = [];
    for (var y = 0; y < H; y += step) for (var x = 0; x < W; x += step) {
      if (img[(y * W + x) * 4 + 3] > 128) {
        var a = Math.random() * Math.PI * 2, sp = 0.4 + Math.random() * 2.2;
        out.push({ x: x, y: y, vx: Math.cos(a) * sp + (x - W / 2) / W * 3, vy: Math.sin(a) * sp - 0.6 - Math.random(), d: Math.random() * 0.35, s: step });
      }
    }
    return out;
  }

  function drawGlitch(k, t) {
    // k: 0..1 glitch strength
    ctx.clearRect(0, 0, W, H);
    var off = (4 + 26 * k) * dpr;
    ctx.globalCompositeOperation = "lighter";
    var chans = [["#ff2a55", -off, 0], ["#00ff9d", 0, 0], ["#3a7bff", off, 0]];
    for (var c = 0; c < 3; c++) {
      ctx.save();
      ctx.globalAlpha = c === 1 ? 1 : 0.85;
      ctx.drawImage(src, chans[c][1] + (Math.random() - 0.5) * off * 0.4, (Math.random() - 0.5) * off * 0.2);
      ctx.globalCompositeOperation = "source-in";
      ctx.fillStyle = chans[c][0]; ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    ctx.globalCompositeOperation = "source-over";
    // white core
    ctx.globalAlpha = 1 - k * 0.6; ctx.drawImage(src, 0, 0); ctx.globalAlpha = 1;
    // slice shifts
    var slices = Math.floor(3 + k * 14);
    for (var i = 0; i < slices; i++) {
      var sy = Math.random() * H, sh = (2 + Math.random() * 40 * k) * dpr, dx = (Math.random() - 0.5) * 160 * k * dpr;
      ctx.drawImage(cv, 0, sy, W, sh, dx, sy, W, sh);
    }
    // ordered dither eats the letters
    if (k > 0.05) {
      var cell = Math.max(3, Math.round(4 * dpr)), thr = k * 16;
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "#000";
      var cx0 = W * 0.04, cx1 = W * 0.96, cy0 = H / 2 - fontPx * 0.7, cy1 = H / 2 + fontPx * 0.7;
      for (var y = cy0; y < cy1; y += cell) for (var x = cx0; x < cx1; x += cell) {
        var bx = ((x / cell) | 0) & 3, by = ((y / cell) | 0) & 3;
        if (BAYER[by * 4 + bx] < thr + Math.sin(x * 0.01 + t * 9) * 2) ctx.fillRect(x, y, cell, cell);
      }
      ctx.globalCompositeOperation = "source-over";
    }
    // scanline
    ctx.fillStyle = "rgba(0,255,157," + (0.15 + 0.5 * k) + ")";
    ctx.fillRect(0, ((t * 1.7) % 1) * H, W, 2 * dpr);
  }

  function drawParticles(k) {
    ctx.clearRect(0, 0, W, H);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], e = Math.max(0, k - p.d) / (1 - p.d);
      if (e >= 1) continue;
      var ee = e * e * 60 * dpr, a = 1 - e;
      var x = p.x + p.vx * ee + Math.sin(p.y * 0.02 + e * 6) * 10 * e * dpr, y = p.y + p.vy * ee;
      ctx.fillStyle = e < 0.25 ? "rgba(255,255,255," + a + ")" : "rgba(0,255,157," + a + ")";
      ctx.fillRect(x, y, p.s * (1 - e * 0.5), p.s * (1 - e * 0.5));
    }
  }

  var HOLD = 1.0, GLITCH = 0.8, BURST = 1.2;
  function frame(now) {
    if (done) return;
    var t = (now - t0) / 1000;
    if (t < HOLD) {
      drawGlitch(Math.random() < 0.08 ? 0.25 : 0.02, t);
    } else if (t < HOLD + GLITCH) {
      var k = (t - HOLD) / GLITCH;
      drawGlitch(Math.min(1, k * k * 1.4 + Math.random() * 0.15), t);
      cv.style.backgroundColor = "rgba(0,0,0," + (1 - k * 0.4) + ")";
    } else if (t < HOLD + GLITCH + BURST) {
      if (!parts) { parts = buildParticles(); reveal(); }
      var b = (t - HOLD - GLITCH) / BURST;
      cv.style.backgroundColor = "rgba(0,0,0," + Math.max(0, 0.6 - b * 1.4) + ")";
      drawParticles(b);
    } else { finish(); return; }
    requestAnimationFrame(frame);
  }

  var revealed = false;
  function reveal() {
    if (revealed) return; revealed = true;
    document.body.classList.remove("intro");
    hero.classList.add("rv-lines");
    requestAnimationFrame(function () { requestAnimationFrame(function () { hero.classList.add("in"); }); });
  }
  function finish() {
    done = true; reveal();
    cv.style.opacity = "0";
    setTimeout(function () { cv.remove(); }, 400);
  }

  size();
  addEventListener("resize", function () { if (!done) size(); });
  addEventListener("keydown", finish, { once: true });
  cv.addEventListener("pointerdown", finish);
  var go = function () { size(); t0 = performance.now(); requestAnimationFrame(frame); };
  var fontWait = document.fonts && document.fonts.load ? document.fonts.load('800 100px "Archivo"') : Promise.resolve();
  Promise.race([fontWait, new Promise(function (r) { setTimeout(r, 900); })]).then(go, go);
  setTimeout(finish, 5000);
})();
