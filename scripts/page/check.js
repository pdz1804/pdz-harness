// Injected at the end of a page by `pdz page check`. It runs in the browser and writes its
// findings as JSON into a hidden pre element with id pdz-check, which the caller reads from the dumped DOM.
(() => {
  const problems = [];
  const add = (kind, msg) => problems.push({ kind, msg });

  const short = (s, n = 36) => {
    const t = String(s || "").replace(/\s+/g, " ").trim();
    return t.length > n ? `${t.slice(0, n - 1)}...` : t;
  };
  const sel = (el) => {
    const cls = typeof el.className === "string" && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : "";
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${cls}`;
  };
  const shown = (el) => {
    const cs = getComputedStyle(el);
    return cs.display !== "none" && cs.visibility !== "hidden" && el.getClientRects().length > 0;
  };
  const SKIP = "svg, script, style, noscript, #pdz-check";

  function overflow() {
    const iw = window.innerWidth;
    const wider = document.documentElement.scrollWidth - iw;
    if (wider > 0) add("overflow", `the page is ${wider}px wider than the window`);
    // body clips sideways, so scrollWidth stays honest only when nothing is clipped: look at elements too.
    const hit = new Set();
    for (const el of document.body.querySelectorAll("*")) {
      if (el.closest("svg") && el.tagName.toLowerCase() !== "svg") continue;
      if (el.closest("#pdz-check, script, style")) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || (r.right <= iw + 1 && r.left >= -1)) continue;
      let scroller = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (getComputedStyle(p).overflowX !== "visible") { scroller = true; break; }
      }
      if (scroller || (el.parentElement && hit.has(el.parentElement))) continue;
      hit.add(el);
      if (hit.size <= 5) add("overflow", `${sel(el)} reaches ${Math.round(r.right - iw)}px past the right edge`);
    }
  }

  function smallText() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const found = new Map();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.nodeValue.trim()) continue;
      const el = n.parentElement;
      if (!el || el.closest(SKIP) || !shown(el)) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 12.995) {
        const key = `${sel(el)} ${fs}`;
        found.set(key, (found.get(key) || { el, fs, n: 0 }));
        found.get(key).n += 1;
      }
    }
    for (const { el, fs, n } of found.values()) add("small-text", `text is ${+fs.toFixed(1)}px, under 13px, in ${sel(el)} (${n}x)`);
  }

  function links() {
    for (const a of document.querySelectorAll('a[href^="#"]')) {
      const id = a.getAttribute("href").slice(1);
      if (!id) continue;
      let name = id;
      try { name = decodeURIComponent(id); } catch { /* keep raw */ }
      if (!document.getElementById(name)) add("broken-link", `link "${short(a.textContent)}" points to #${id}, which does not exist`);
    }
    for (const img of document.querySelectorAll("img:not([alt])")) add("image-alt", `an image has no alt text: ${short(img.getAttribute("src"), 50)}`);
  }

  const box = (r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height });
  // Font boxes are taller than the ink; trim them so a label sitting near a line is not a false alarm.
  const ink = (r) => ({ l: r.left + 0.5, r: r.right - 0.5, t: r.top + r.height * 0.15, b: r.bottom - r.height * 0.15 });
  const overlap = (a, b) => ({ x: Math.min(a.r, b.r) - Math.max(a.l, b.l), y: Math.min(a.b, b.b) - Math.max(a.t, b.t) });
  const NOT_DRAWN = "marker, defs, clipPath, mask, pattern, symbol";

  function figures() {
    let index = 0;
    for (const svg of document.querySelectorAll("svg.dg")) {
      index += 1;
      const fig = svg.closest("figure");
      const name = `figure ${(fig && fig.id) || index}`;
      const ctm = svg.getScreenCTM();
      if (!ctm || !shown(svg)) continue;
      const vb = svg.viewBox.baseVal;
      let view;
      if (vb && vb.width) {
        const p = new DOMPoint(vb.x, vb.y).matrixTransform(ctm);
        const q = new DOMPoint(vb.x + vb.width, vb.y + vb.height).matrixTransform(ctm);
        view = { l: p.x, t: p.y, r: q.x, b: q.y };
      } else {
        view = box(svg.getBoundingClientRect());
      }
      const texts = [...svg.querySelectorAll("text")]
        .filter((t) => !t.closest(NOT_DRAWN) && t.textContent.trim() && t.getClientRects().length)
        .map((el) => {
          const raw = el.getBoundingClientRect();
          return { el, label: short(el.textContent, 28), full: box(raw), ink: ink(raw) };
        });

      for (const t of texts) {
        const f = t.full;
        if (f.l < view.l - 1 || f.r > view.r + 1 || t.ink.t < view.t - 1 || t.ink.b > view.b + 1) {
          add("svg-outside", `${name}: text "${t.label}" is outside the drawing`);
        }
      }
      for (let i = 0; i < texts.length; i++) {
        for (let j = i + 1; j < texts.length; j++) {
          const o = overlap(texts[i].ink, texts[j].ink);
          if (o.x > 1 && o.y > 1) add("svg-overlap", `${name}: text "${texts[i].label}" overlaps text "${texts[j].label}"`);
        }
      }
      for (const rect of svg.querySelectorAll("rect")) {
        if (rect.closest(NOT_DRAWN)) continue;
        const rb = rect.getBoundingClientRect();
        if (!rb.width || !rb.height) continue;
        const b = box(rb);
        for (const t of texts) {
          const o = overlap(t.ink, { l: b.l, r: b.r, t: b.t, b: b.b });
          if (o.x <= 0.5 || o.y <= 0.5) continue;
          const inside = t.ink.l >= b.l - 1 && t.ink.r <= b.r + 1 && t.ink.t >= b.t - 1 && t.ink.b <= b.b + 1;
          if (!inside) add("svg-border", `${name}: text "${t.label}" crosses the border of a box`);
        }
      }
      for (const el of svg.querySelectorAll("line, path, polyline")) {
        if (el.closest(NOT_DRAWN) || typeof el.getTotalLength !== "function") continue;
        const m = el.getScreenCTM();
        let len = 0;
        try { len = el.getTotalLength(); } catch { len = 0; }
        if (!m || !len) continue;
        const steps = Math.max(2, Math.min(1500, Math.ceil((len * Math.hypot(m.a, m.b)) / 3)));
        const hitText = new Set();
        for (let k = 0; k <= steps; k++) {
          const p = el.getPointAtLength((len * k) / steps);
          const x = m.a * p.x + m.c * p.y + m.e;
          const y = m.b * p.x + m.d * p.y + m.f;
          for (const t of texts) {
            if (x > t.ink.l + 1 && x < t.ink.r - 1 && y > t.ink.t && y < t.ink.b) hitText.add(t);
          }
        }
        for (const t of hitText) add("svg-line", `${name}: a ${el.tagName.toLowerCase()} passes through text "${t.label}"`);
      }
      let smallest = null;
      for (const t of texts) {
        const m = t.el.getScreenCTM();
        if (!m) continue;
        const px = parseFloat(getComputedStyle(t.el).fontSize) * Math.hypot(m.a, m.b);
        if (px < 10.95 && (!smallest || px < smallest.px)) smallest = { px, label: t.label, n: 0 };
      }
      if (smallest) {
        smallest.n = texts.filter((t) => {
          const m = t.el.getScreenCTM();
          return m && parseFloat(getComputedStyle(t.el).fontSize) * Math.hypot(m.a, m.b) < 10.95;
        }).length;
        add("svg-small", `${name}: ${smallest.n} text(s) render under 11px at this width, smallest ${+smallest.px.toFixed(1)}px ("${smallest.label}")`);
      }
    }
  }

  function parseColor(s) {
    const nums = (s.match(/-?[\d.]+%?/g) || []).map((v) => (v.endsWith("%") ? parseFloat(v) / 100 : parseFloat(v)));
    if (nums.length < 3) return null;
    const unit = /^color\(/.test(s) ? 255 : 1;
    const a = nums.length > 3 ? nums[3] : 1;
    return [nums[0] * unit, nums[1] * unit, nums[2] * unit, a];
  }
  const over = (top, under) => {
    const a = top[3];
    return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1);
  };
  const lum = (c) => {
    const f = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };

  function contrast() {
    const found = new Map();
    for (const el of document.querySelectorAll("p, li, td, th, a")) {
      if (el.closest(SKIP) || !shown(el)) continue;
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim())) continue;
      const fg = parseColor(getComputedStyle(el).color);
      if (!fg) continue;
      let bg = [255, 255, 255, 1];
      const layers = [];
      for (let p = el; p; p = p.parentElement) {
        const c = parseColor(getComputedStyle(p).backgroundColor);
        if (c && c[3] > 0) layers.push(c);
        if (c && c[3] >= 1) break;
      }
      for (const layer of layers.reverse()) bg = over(layer, bg);
      const text = over(fg, bg);
      const l1 = lum(text);
      const l2 = lum(bg);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      if (ratio < 4.5) {
        const key = `${text.map(Math.round)}|${bg.map(Math.round)}`;
        const prev = found.get(key) || { ratio, el, n: 0 };
        prev.n += 1;
        found.set(key, prev);
      }
    }
    for (const { ratio, el, n } of found.values()) add("contrast", `text contrast is ${ratio.toFixed(2)}:1, under 4.5:1, in ${sel(el)} (${n}x)`);
  }

  async function run() {
    const fonts = document.fonts ? document.fonts.ready : Promise.resolve();
    await Promise.race([fonts, new Promise((r) => setTimeout(r, 3000))]);
    for (const step of [overflow, smallText, links, figures, contrast]) {
      try { step(); } catch (e) { add("error", `${step.name} check failed: ${e.message}`); }
    }
  }

  const finish = () => {
    const pre = document.createElement("pre");
    pre.id = "pdz-check";
    pre.hidden = true;
    const result = { innerWidth: window.innerWidth, theme: document.documentElement.dataset.theme || "", problems };
    pre.textContent = JSON.stringify(result);
    document.body.appendChild(pre);
    if (window.parent !== window) window.parent.postMessage({ pdzCheck: result }, "*");
  };
  run().then(finish, (e) => { add("error", `check failed: ${e.message}`); finish(); });
})();
