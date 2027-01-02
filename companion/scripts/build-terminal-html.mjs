#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Build the page the terminal WebView loads: xterm.js and its fit and search
// addons inlined (no network), a monospace font, plus a small bridge to the app.
// Runs after npm install; the output is generated, not committed.
//
//   node scripts/build-terminal-html.mjs

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, 'node_modules', path), 'utf8');

const xtermJs = read('@xterm/xterm/lib/xterm.js');
const xtermCss = read('@xterm/xterm/css/xterm.css');
const fitJs = read('@xterm/addon-fit/lib/addon-fit.js');
// The find bar's search (the desktop's terminal uses the same addon).
const searchJs = read('@xterm/addon-search/lib/addon-search.js');
// Functions the page carries as TypeScript writes them in ES5.
const pageFunctions = (fileName) => {
  const ts = createRequire(import.meta.url)('typescript');
  const source = readFileSync(join(root, 'scripts', fileName), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES5, module: ts.ModuleKind.CommonJS, removeComments: false },
    fileName,
  });
  const module = { exports: {} };
  new Function('module', 'exports', outputText)(module, module.exports);
  return module.exports;
};
// The terminal answers no questions.
const { quietReplies, isFocusReport } = pageFunctions('terminal-replies.ts');
// A drag scrolls a full-screen program.
const { programScroll } = pageFunctions('terminal-scroll.ts');
// Where the view rests on a terminal taller than the phone.
const { restingTop } = pageFunctions('terminal-follow.ts');
// The links in the terminal's lines, as the desktop's terminal finds them
// (@axiboard/shared/terminal-text-links): a file's path, a web address, and the
// axiboard-ui:// of an interface an agent showed. A tap on one opens it. The
// page gets it as a classic script that sets TerminalTextLinks.
const terminalLinksJs = createRequire(import.meta.url)('esbuild').buildSync({
  entryPoints: [createRequire(import.meta.url).resolve('@axiboard/shared/terminal-text-links')],
  bundle: true,
  format: 'iife',
  globalName: 'TerminalTextLinks',
  platform: 'neutral',
  write: false,
  logLevel: 'silent',
}).outputFiles[0].text;

// The terminal font. A WebView cannot use the app's fonts, and Android has
// neither Menlo nor the symbols Claude Code and Codex print, so the page
// carries its own. Adwaita Mono (SIL OFL 1.1, @fontsource/adwaita-mono) has
// ASCII, box drawing, block elements, arrows, and ⏵ ⏺ ⏸ ✻ ✳ ✢ ⎿ ❯ ● ✓ … all
// one cell wide, which a terminal needs: xterm's DOM renderer draws every
// character from the font (its own box drawing only works with WebGL).
// The usual coding fonts fall short here: the JetBrains Mono package has no
// box drawing (its Google Fonts subsets leave it out), and Fira Code,
// Cascadia Mono and DejaVu Sans Mono have no ⏵ ⏺ ⏸.
//
// The font is cut down to the blocks a terminal shows, which takes it from
// about 360 KB to under 100 KB per weight.
const TERMINAL_FONT_FAMILY = 'Adwaita Mono';
const FONT_RANGES = [
  [0x0020, 0x007e],
  [0x00a0, 0x024f], // Latin, Latin-1, Latin Extended A and B
  [0x0300, 0x036f], // combining accents
  [0x0370, 0x03ff],
  [0x0400, 0x04ff], // Greek, Cyrillic
  [0x2000, 0x20cf], // punctuation (… • ›), super- and subscripts, currency
  [0x2100, 0x21ff], // letterlike, number forms, arrows
  [0x2200, 0x23ff], // math operators, technical (⌘ ⏎ ⏵ ⏺ ⏸ ⎿)
  [0x2400, 0x24ff], // control pictures, enclosed alphanumerics
  [0x2500, 0x25ff], // box drawing, block elements, geometric shapes (● ○ ■ ▶)
  [0x2600, 0x27bf], // symbols, dingbats (⚠ ★ ✓ ✗ ✻ ✳ ✶ ✢ ❯)
  [0x27c0, 0x28ff], // arrows, braille (spinners)
  [0x2900, 0x297f],
  [0x2b00, 0x2bff], // more arrows and symbols
  [0xe0a0, 0xe0d7], // powerline
  [0xfffd, 0xfffd],
  [0x1fb00, 0x1fbff], // legacy computing (sextants)
];

const fontDir = join(root, 'node_modules', '@fontsource/adwaita-mono');

async function terminalFont(weight) {
  const full = readFileSync(join(fontDir, 'files', `adwaita-mono-latin-${weight}-normal.woff2`));
  let text = '';
  for (const [from, to] of FONT_RANGES) for (let c = from; c <= to; c++) text += String.fromCodePoint(c);
  try {
    const { default: subsetFont } = await import('subset-font');
    // No layout features: a terminal must not join "->" or "fi" into one glyph.
    // The copyright and license stay in the font's name table (ids 0, 13, 14).
    return await subsetFont(full, text, { targetFormat: 'woff2', keepFeatures: [], noHinting: true, preserveNameIds: [0, 13, 14] });
  } catch (err) {
    console.warn(`terminal page: could not cut down the ${weight} font (${err.message}); using all of it`);
    return full;
  }
}

// The @font-face rules, and the license comment that goes with them. Without
// the dev dependencies (an install that leaves them out) the page falls back
// to the system's monospace font.
async function fontStyles() {
  if (!existsSync(fontDir)) {
    console.warn('terminal page: @fontsource/adwaita-mono is not installed; the terminal uses the system font');
    return '';
  }
  const faces = await Promise.all(
    [400, 700].map(
      async (weight) => `@font-face {
  font-family: '${TERMINAL_FONT_FAMILY}';
  font-style: normal;
  font-weight: ${weight};
  font-display: block;
  src: url(data:font/woff2;base64,${(await terminalFont(weight)).toString('base64')}) format('woff2');
}`,
    ),
  );
  // The LICENSE starts with the copyright lines, then a blank line.
  const copyright = readFileSync(join(fontDir, 'LICENSE'), 'utf8')
    .split(/\r?\n\s*\r?\n/)[0]
    .split(/\r?\n/)
    .join('; ');
  return `/* ${TERMINAL_FONT_FAMILY}, licensed under the SIL Open Font License 1.1 (https://openfontlicense.org). ${copyright} */\n${faces.join('\n')}`;
}
const fontFaces = await fontStyles();

// The bridge: the app calls window.ax.* through injectJavaScript; the page
// answers with postMessage({ type, ... }).
//
// Scrolling is done here, not by the browser: at the computer's width the
// terminal is wider than the phone (one finger pans sideways) and often
// taller (the page scrolls the part of the screen below the fold), and xterm
// scrolls its scrollback only for a mouse wheel. A full-screen program scrolls
// itself: it gets the wheel (terminal-scroll.ts). A drag locks to one axis so
// sideways and up/down never fight.
const bridge = `
(function () {
  var post = function (message) { window.ReactNativeWebView.postMessage(JSON.stringify(message)); };
  ${quietReplies.toString()}
  ${isFocusReport.toString()}
  ${programScroll.toString()}
  ${restingTop.toString()}
  var family = '"${TERMINAL_FONT_FAMILY}", monospace';
  // The page's own colours (xterm's ANSI ones), without an app theme.
  var OWN_THEME = { background: '#111118', foreground: '#d0d0e0', cursor: '#8088ff', selectionBackground: 'rgba(128,136,255,0.35)' };
  // xterm measures the cell from the font when it opens: with the font not
  // loaded yet it measures a fallback and spaces the real letters out.
  var loaded = false;
  var fonts = Promise.all(['400', '700'].map(function (weight) {
    return document.fonts.load(weight + ' 12px "${TERMINAL_FONT_FAMILY}"', 'M─⏵');
  })).then(function () { loaded = true; });
  var timeout = new Promise(function (resolve) { setTimeout(resolve, 3000); });
  Promise.race([fonts, timeout]).then(start, start);

  function start() {
    var term = new Terminal({
      fontSize: 12,
      fontFamily: family,
      // The font's own line height (1.25 em) already has room between rows,
      // and box drawing only joins up from row to row at that height.
      letterSpacing: 0,
      lineHeight: 1,
      scrollback: 5000,
      cursorBlink: false,
      theme: OWN_THEME,
      // The search addon marks its matches with decorations, which xterm still calls a proposed API.
      allowProposedApi: true,
      // A hyperlink (OSC 8), whose text may say another address than the one it opens: the app asks first.
      linkHandler: {
        allowNonHttpProtocols: true,
        activate: function (e, address) { openLink(TerminalTextLinks.linkOfAddress(address), true); },
      },
    });
    // What the app does with a link; asks: it shows the address and asks before it opens a web page.
    function openLink(link, asks) {
      if (!link) return;
      if (link.kind === 'file') post({ type: 'file', reference: link.target });
      else if (link.kind === 'ui') post({ type: 'ui', id: link.target });
      else post({ type: 'web', url: link.target, asks: !!asks });
    }
    // A mouse: a click on a web address or an interface's opens it, as on the desktop.
    term.registerLinkProvider({
      provideLinks: function (y, done) {
        var links = TerminalTextLinks.textLinksAt(term, y).filter(function (link) { return link.kind !== 'file'; });
        done(links.length ? links.map(function (link) {
          return { text: link.target, range: link.range, activate: function () { openLink(link); } };
        }) : undefined);
      },
    });
    var fit = new FitAddon.FitAddon();
    term.loadAddon(fit);
    var search = new SearchAddon.SearchAddon();
    term.loadAddon(search);
    var wrap = document.getElementById('wrap');
    var el = document.getElementById('term');
    var bar = document.getElementById('hbar');
    quietReplies(term);
    term.open(el);
    term.onData(function (data) { if (!isFocusReport(data)) post({ type: 'input', data: data }); });

    // A hardware keyboard, as the desktop's terminal takes it: Shift+Enter is
    // a new line for the CLIs, not a send. On a computer that is no Mac, so is
    // Ctrl+Enter, Ctrl+C copies a selection (it interrupts without one) and Ctrl+V
    // pastes, with Shift too; xterm would send them to the program. On a phone or
    // a tablet they go to the program: a long press copies and pastes there.
    // axiboardComputer: put in by Axiboard Remote (desktop/src/addresses.ts).
    var apple = /Mac|iPhone|iPad/.test(navigator.platform);
    var copies = !!window.axiboardComputer && !apple;
    // In a split, Cmd (Ctrl elsewhere) + Alt + an arrow moves to another pane: the app does it.
    var paneKeys = false;
    if (term.textarea) term.textarea.addEventListener('focus', function () { post({ type: 'focus' }); });
    term.attachCustomKeyEventHandler(function (e) {
      if (e.isComposing) return true;
      var down = e.type === 'keydown';
      if (paneKeys && e.altKey && !e.shiftKey && (apple ? e.metaKey : e.ctrlKey) && /^Arrow/.test(e.key)) {
        e.preventDefault();
        if (down) post({ type: 'pane', key: e.key });
        return false;
      }
      if (e.key === 'Enter' && !e.altKey && !e.metaKey && (e.shiftKey ? !e.ctrlKey : e.ctrlKey && copies)) {
        e.preventDefault();
        if (down) post({ type: 'input', data: '\\x1b[13;2u' });
        return false;
      }
      if (!copies || !down || !e.ctrlKey || e.altKey || e.metaKey) return true;
      var key = e.key.toLowerCase();
      if (key === 'c' && term.hasSelection()) {
        e.preventDefault();
        post({ type: 'copy', text: term.getSelection() });
        term.clearSelection();
        return false;
      }
      // Left to the browser, whose paste xterm hears and brackets.
      return key !== 'v';
    });

    // The terminal has the phone's size (Fit to phone), not the computer's.
    var fitted = false;
    // Keep the cursor and the newest line in view: true until the user scrolls away from them.
    var follow = true;

    var screen = function () { return el.querySelector('.xterm-screen'); };
    var cellWidth = function () { var s = screen(); return s && term.cols ? s.clientWidth / term.cols : 7; };
    var cellHeight = function () { var s = screen(); return s && term.rows ? s.clientHeight / term.rows : 14; };
    var maxTop = function () { return Math.max(0, wrap.scrollHeight - wrap.clientHeight); };
    var maxLeft = function () { return Math.max(0, wrap.scrollWidth - wrap.clientWidth); };
    // How far down the page rests while it follows (terminal-follow.ts).
    var newestTop = function () { return restingTop(term, { rowHeight: cellHeight(), height: wrap.clientHeight, maxTop: maxTop() }); };

    // The thin bar under the terminal that shows where the view is sideways.
    function showBar() {
      var view = wrap.clientWidth, all = wrap.scrollWidth;
      if (all <= view + 1) { bar.style.opacity = '0'; return; }
      var width = Math.max(24, view * view / all);
      bar.style.width = width + 'px';
      bar.style.transform = 'translateX(' + (wrap.scrollLeft / (all - view)) * (view - width) + 'px)';
      bar.style.opacity = '1';
    }

    // One vertical position over everything: the scrollback (xterm scrolls it
    // by lines), then the part of the screen below the fold (the page scrolls
    // that). The page is only scrolled down while xterm shows its newest lines.
    function position() { return term.buffer.active.viewportY * cellHeight() + wrap.scrollTop; }
    function limit() { return term.buffer.active.baseY * cellHeight() + maxTop(); }
    function setPosition(px) {
      var h = cellHeight(), scrollback = term.buffer.active.baseY * h;
      px = Math.max(0, Math.min(px, limit()));
      if (px < scrollback) {
        term.scrollToLine(Math.floor(px / h));
        wrap.scrollTop = 0;
      } else {
        term.scrollToBottom();
        wrap.scrollTop = px - scrollback;
      }
      follow = px >= scrollback + newestTop() - 2;
      return px;
    }
    function setLeft(px) {
      wrap.scrollLeft = Math.max(0, Math.min(px, maxLeft()));
      showBar();
      return wrap.scrollLeft;
    }
    function keepNewestInView() {
      if (follow) { term.scrollToBottom(); wrap.scrollTop = newestTop(); }
      showBar();
    }
    // After new output, while the view follows: down to the newest, and up only when the cursor left the view above
    // (a program that redraws walks its cursor up, and the view must not jump with it). Scrollback being read stays.
    function followOutput() {
      var buffer = term.buffer.active;
      if (!follow || buffer.viewportY !== buffer.baseY) return;
      var top = newestTop();
      if (top > wrap.scrollTop || buffer.cursorY * cellHeight() < wrap.scrollTop) wrap.scrollTop = top;
    }
    // After a replay: the prompt and the cursor in view (the left edge, unless
    // the cursor is further right than the phone is wide).
    function revealCursor() {
      var x = (term.buffer.active.cursorX + 1) * cellWidth();
      setLeft(x > wrap.clientWidth ? x - wrap.clientWidth + 4 * cellWidth() : 0);
      follow = true;
      keepNewestInView();
    }

    // The link under a point of the screen, as the desktop's terminal finds
    // them (TerminalTextLinks), or null.
    function linkAt(clientX, clientY) {
      var s = screen();
      if (!s) return null;
      var rect = s.getBoundingClientRect();
      var col = Math.floor((clientX - rect.left) / cellWidth()) + 1;
      var row = Math.floor((clientY - rect.top) / cellHeight());
      if (col < 1 || col > term.cols || row < 0 || row >= term.rows) return null;
      return TerminalTextLinks.textLinkAt(term, col, term.buffer.active.viewportY + row + 1);
    }

    // On the alternate screen there is no scrollback: the program scrolls, at
    // the place the finger came down.
    var wheelAt = { x: 0, y: 0 };
    var program = programScroll({
      top: function () { return wrap.scrollTop; },
      maxTop: maxTop,
      setTop: function (px) { wrap.scrollTop = px; follow = px >= maxTop() - 2; },
      rowHeight: cellHeight,
    }, function (direction) {
      term.element.dispatchEvent(new WheelEvent('wheel', {
        deltaY: direction, deltaMode: WheelEvent.DOM_DELTA_LINE, clientX: wheelAt.x, clientY: wheelAt.y, bubbles: true, cancelable: true,
      }));
    });
    function inProgram() { return term.buffer.active.type === 'alternate'; }

    var touch = null;
    var fling = 0;
    wrap.addEventListener('touchstart', function (e) {
      cancelAnimationFrame(fling);
      if (e.touches.length !== 1) { touch = null; return; }
      var t = e.touches[0];
      wheelAt = { x: t.clientX, y: t.clientY };
      program.start();
      touch = { x: t.clientX, y: t.clientY, lastY: t.clientY, left: wrap.scrollLeft, pos: position(), axis: null, at: e.timeStamp, moves: [{ x: t.clientX, y: t.clientY, at: e.timeStamp }] };
    }, { passive: true });
    wrap.addEventListener('touchmove', function (e) {
      if (!touch || e.touches.length !== 1) return;
      var t = e.touches[0], dx = t.clientX - touch.x, dy = t.clientY - touch.y;
      if (!touch.axis) {
        // A tap stays a tap (it focuses the terminal); lock once it moves.
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        touch.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      }
      e.preventDefault();
      if (touch.axis === 'x') setLeft(touch.left - dx);
      else if (inProgram()) program.by(touch.lastY - t.clientY);
      else setPosition(touch.pos - dy);
      touch.lastY = t.clientY;
      touch.moves.push({ x: t.clientX, y: t.clientY, at: e.timeStamp });
      if (touch.moves.length > 6) touch.moves.shift();
    }, { passive: false });
    wrap.addEventListener('touchend', function (e) {
      var done = touch;
      touch = null;
      // A tap on a link: the app opens it, and focuses the terminal instead
      // when the computer finds no such file. Not focusing it here keeps the
      // keyboard down while it opens.
      if (done && !done.axis && e.timeStamp - done.at < 500) {
        var link = linkAt(done.x, done.y);
        if (link) { e.preventDefault(); openLink(link); }
        return;
      }
      if (!done || !done.axis || done.moves.length < 2) return;
      // Keep going for a moment at the speed the finger left with.
      var first = done.moves[0], last = done.moves[done.moves.length - 1];
      var ms = last.at - first.at;
      if (ms <= 0 || e.timeStamp - last.at > 80) return;
      var speed = done.axis === 'x' ? (last.x - first.x) / ms : (last.y - first.y) / ms;
      var at = done.axis === 'x' ? wrap.scrollLeft : position();
      var before = performance.now();
      var step = function (now) {
        var dt = now - before;
        before = now;
        at -= speed * dt;
        var reached = at;
        if (done.axis === 'x') reached = setLeft(at);
        else if (inProgram()) program.by(-speed * dt);
        else reached = setPosition(at);
        speed *= Math.pow(0.996, dt);
        if (Math.abs(speed) > 0.03 && Math.abs(reached - at) < 1) fling = requestAnimationFrame(step);
      };
      fling = requestAnimationFrame(step);
    });
    wrap.addEventListener('touchcancel', function () { touch = null; });
    // A mouse: Ctrl (Cmd on a Mac) and a click on a file's path opens it, as on the desktop.
    wrap.addEventListener('click', function (e) {
      if (!(apple ? e.metaKey : e.ctrlKey) || term.hasSelection()) return;
      var link = linkAt(e.clientX, e.clientY);
      // The others are the link provider's.
      if (link && link.kind === 'file') openLink(link);
    });
    // A trackpad or mouse on a tablet: sideways wheel pans, up/down stays xterm's.
    wrap.addEventListener('wheel', function (e) {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      setLeft(wrap.scrollLeft + e.deltaX);
    }, { passive: false });

    // Find (the app's find bar): the addon marks the matches and selects the
    // current one, which comes into view through the page's own scrolling
    // (the addon scrolls xterm only). It tells the count when the matches
    // change: -1 for the current one past its limit (1000).
    var finding = null;
    search.onDidChangeResults(function (e) {
      if (!finding) return;
      post({ type: 'find', count: e.resultCount, current: e.resultIndex + 1, limited: e.resultIndex < 0 && e.resultCount > 0 });
    });
    function revealMatch() {
      var at = term.getSelectionPosition();
      if (!at) return;
      var h = cellHeight(), w = cellWidth();
      setPosition(at.start.y * h - (wrap.clientHeight - h) / 2);
      var left = at.start.x * w, right = (at.start.y === at.end.y ? at.end.x : term.cols) * w;
      if (left < wrap.scrollLeft || right > wrap.scrollLeft + wrap.clientWidth) setLeft(left - wrap.clientWidth / 3);
      else showBar();
    }

    function postSize() {
      var s = screen();
      post({ type: 'size', cols: term.cols, rows: term.rows, width: s ? s.clientWidth : 0 });
    }
    term.onResize(function () { postSize(); keepNewestInView(); });

    // The page got shorter or taller (the keyboard, a rotation): keep the
    // cursor in view; a fitted terminal takes the new size.
    var refit = 0;
    window.addEventListener('resize', function () {
      keepNewestInView();
      if (fitted) { clearTimeout(refit); refit = setTimeout(function () { if (fitted) window.ax.measure(); }, 150); }
    });

    window.ax = {
      // An app theme's colours (terminalPalette), or null for the page's own.
      // contrast: the least a text must stand out of its background; programs
      // pick colours for a dark terminal, which a light one must still show.
      theme: function (palette, contrast) {
        var next = palette || OWN_THEME;
        term.options.theme = next;
        term.options.minimumContrastRatio = palette ? contrast : 1;
        document.documentElement.style.background = next.background;
        document.body.style.background = next.background;
        // The sideways bar: the text's colour, faint (the style sheet's own without a theme).
        bar.style.background = palette ? next.foreground : '';
        bar.style.filter = palette ? 'opacity(0.28)' : '';
      },
      // The replay: once it is drawn the app takes its spinner away.
      reset: function (data, cols, rows) {
        term.reset();
        if (cols && rows) term.resize(cols, rows);
        term.write(data, function () { revealCursor(); post({ type: 'loaded' }); });
        postSize();
      },
      write: function (data) { term.write(data, followOutput); },
      resize: function (cols, rows) { if (cols && rows) term.resize(cols, rows); },
      fontSize: function (size) {
        term.options.fontSize = size;
        requestAnimationFrame(function () { postSize(); keepNewestInView(); });
      },
      // The size that fills the screen at the current font size. The container
      // takes the screen's width for this; otherwise it grows with the
      // terminal (to scroll sideways) and the fit would measure the terminal.
      measure: function () {
        fitted = true;
        el.style.display = 'block';
        el.style.width = '100%';
        var size = fit.proposeDimensions();
        post({ type: 'measure', cols: size ? size.cols : null, rows: size ? size.rows : null });
      },
      // Back to the computer's width: let the container grow again.
      unfit: function () {
        fitted = false;
        el.style.display = '';
        el.style.width = '';
      },
      focus: function () { term.focus(); },
      paneKeys: function (on) { paneKeys = !!on; },
      blur: function () { term.blur(); },
      // The key bar's Paste, Copy and Select All. paste() goes through xterm,
      // which brackets the text when the program asked for bracketed paste.
      paste: function (text) { term.paste(text); },
      copy: function () { post({ type: 'copy', text: term.getSelection() }); },
      // Ask an agent about the selection.
      ask: function () { post({ type: 'ask', text: term.getSelection() }); },
      selectAll: function () { term.selectAll(); },
      // The find bar: options { isRegex, matchCase, wholeWord }, colours
      // { match, active } as #RRGGBB (the app's, in its theme). Typing keeps
      // the current match while it still matches.
      find: function (query, options, colors) {
        finding = {
          query: query,
          options: {
            regex: !!options.isRegex, caseSensitive: !!options.matchCase, wholeWord: !!options.wholeWord,
            decorations: { matchBackground: colors.match, matchOverviewRuler: colors.match, activeMatchBackground: colors.active, activeMatchColorOverviewRuler: colors.active },
          },
        };
        search.findNext(query, Object.assign({ incremental: true }, finding.options));
        revealMatch();
      },
      findNext: function (direction) {
        if (!finding) return;
        if (direction < 0) search.findPrevious(finding.query, finding.options);
        else search.findNext(finding.query, finding.options);
        revealMatch();
      },
      clearFind: function () {
        finding = null;
        search.clearDecorations();
        term.clearSelection();
      },
    };
    // Started without the font (it took too long): measure again once it is there.
    if (!loaded) fonts.then(function () { term.options.fontFamily = 'monospace'; term.options.fontFamily = family; });
    post({ type: 'ready' });
  }
})();
`;

const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<style>
${fontFaces}
${xtermCss}
html, body { margin: 0; height: 100%; background: #111118; }
/* Wider (and often taller) than the screen at the computer's size. The
   bridge scrolls it: touch-action none keeps the browser from panning too. */
#wrap { position: absolute; inset: 0; overflow: hidden; touch-action: none; }
#term { display: inline-block; min-width: 100%; height: 100%; }
#hbar { position: fixed; left: 0; bottom: 1px; height: 3px; border-radius: 2px; background: rgba(208, 208, 224, 0.28); opacity: 0; pointer-events: none; }
</style>
</head>
<body>
<div id="wrap"><div id="term"></div></div>
<div id="hbar"></div>
<script>${xtermJs}</script>
<script>${fitJs}</script>
<script>${searchJs}</script>
<script>${terminalLinksJs}</script>
<script>${bridge}</script>
</body>
</html>`;

const outFile = join(root, 'src', 'terminal', 'terminal-html.generated.ts');
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, `// Generated by scripts/build-terminal-html.mjs from @xterm/xterm, its addons and @fontsource/adwaita-mono. Do not edit.\nexport const TERMINAL_HTML = ${JSON.stringify(html)};\n`);
console.log(`terminal page → src/terminal/terminal-html.generated.ts (${Math.round(html.length / 1024)} KB)`);
