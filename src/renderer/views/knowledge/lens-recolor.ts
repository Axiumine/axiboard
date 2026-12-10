// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The script the Lens's page runs to take the app's accent (legacy knLensRecolor of
// project-knowledge-lens.js, which the tab sent with Function.prototype.toString). It is
// kept as its source text, word for word: it runs inside the webview's page, not here,
// and a minified bundle must not change what is sent.
//
// Its accent becomes the app's. The accent variables and the bright greens take the
// colour itself; every other green in its stylesheets (pressed and hover states,
// borders) turns to the accent's hue, keeping its lightness, saturation and alpha, and
// its greenish greys become the app's cool greys. With `shades` ({ background,
// foreground }, a dark app theme's) every grey takes a shade between the two instead.
// The first values are kept, so another accent or theme starts from them again;
// stylesheets that come later are seen too.
export const KN_LENS_RECOLOR_SOURCE = `function knLensRecolor(accent, shades) {
  const doc = document;
  const state = window.__axLensAccent || (window.__axLensAccent = { originals: new Map(), observing: false });
  state.accent = accent;
  state.shades = shades;
  const COLOR = /#[0-9a-fA-F]{8}\\b|#[0-9a-fA-F]{6}\\b|#[0-9a-fA-F]{3}\\b|rgba?\\([^)]*\\)/g;
  function parse(text) {
    let m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(text);
    if (m) {
      let h = m[1];
      if (h.length === 3) h = h.split('').map(ch => ch + ch).join('');
      return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
    }
    m = /^rgba?\\(\\s*([\\d.]+)[\\s,]+([\\d.]+)[\\s,]+([\\d.]+)\\s*(?:[,/]\\s*([\\d.]+)(%?))?\\s*\\)$/i.exec(text);
    if (!m) return null;
    const a = m[4] == null ? 1 : (m[5] ? Number(m[4]) / 100 : Number(m[4]));
    return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a };
  }
  function hsl({ r, g, b }) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
    if (!d) return { h: 0, s: 0, l };
    const s = d / (1 - Math.abs(2 * l - 1));
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: (h * 60 + 360) % 360, s, l };
  }
  function rgb(h, s, l) {
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
  }
  const A = parse(accent);
  if (!A) return 0;
  const AH = hsl(A);
  const out = (c, a) => (a >= 1 ? \`rgb(\${c.r}, \${c.g}, \${c.b})\` : \`rgba(\${c.r}, \${c.g}, \${c.b}, \${Math.round(a * 1000) / 1000})\`);
  function shift(text) {
    const c = parse(text);
    if (!c) return text;
    const h = hsl(c);
    // A grey (black and white apart) in the theme's: as far from its background as the Lens drew it from black.
    const from = shades && h.s < 0.25 && h.l > 0.01 && h.l < 0.99 && parse(shades.background);
    const to = from && parse(shades.foreground);
    if (to) {
      const t = Math.min(1, Math.max(0, (h.l - 0.04) / 0.86));
      const mix = k => Math.round(from[k] + (to[k] - from[k]) * t);
      return out({ r: mix('r'), g: mix('g'), b: mix('b') }, c.a);
    }
    if (h.h < 85 || h.h > 175 || h.s < 0.08) return text;
    // The Lens's phosphor and its kin are the accent itself.
    if (h.s > 0.6 && h.l > 0.5 && h.l < 0.8) return out(A, c.a);
    // Its greenish greys (backgrounds, lines, dim text) become the app's cool greys, whatever the accent.
    if (h.s < 0.25) return out(rgb(240, Math.min(h.s, 0.15), h.l), c.a);
    return out(rgb(AH.h, Math.min(h.s, Math.max(AH.s, 0.3)), h.l), c.a);
  }
  const VARS = { '--atlas-phosphor': accent, '--atlas-phosphor-mute': \`color-mix(in srgb, \${accent} 50%, black)\` };
  let changed = 0;
  function recolor(rule) {
    let saved = state.originals.get(rule);
    if (!saved) {
      saved = [];
      for (let i = 0; i < rule.style.length; i++) {
        const prop = rule.style[i];
        const value = rule.style.getPropertyValue(prop);
        if (VARS[prop] || (value && value.match(COLOR))) saved.push([prop, value, rule.style.getPropertyPriority(prop)]);
      }
      state.originals.set(rule, saved);
    }
    for (const [prop, value, priority] of saved) {
      const next = VARS[prop] || value.replace(COLOR, shift);
      if (rule.style.getPropertyValue(prop) !== next) { rule.style.setProperty(prop, next, priority); changed++; }
    }
  }
  function walk(rules) {
    for (const rule of Array.from(rules || [])) {
      if (rule.style) recolor(rule);
      if (rule.cssRules) walk(rule.cssRules);
    }
  }
  for (const sheet of Array.from(doc.styleSheets || [])) {
    let rules = null;
    try { rules = sheet.cssRules; } catch { continue; }
    walk(rules);
  }
  if (!state.observing && typeof MutationObserver === 'function' && doc.head) {
    state.observing = true;
    new MutationObserver((records) => {
      for (const r of records) for (const node of r.addedNodes) {
        if (node.nodeName === 'STYLE') knLensRecolorAgain();
        else if (node.nodeName === 'LINK') node.addEventListener('load', knLensRecolorAgain, { once: true });
      }
    }).observe(doc.head, { childList: true });
  }
  function knLensRecolorAgain() { setTimeout(() => window.__axLensRecolor && window.__axLensRecolor(state.accent, state.shades), 0); }
  return changed;
}`;
