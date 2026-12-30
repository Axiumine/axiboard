// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the head's theme scripts do to a page, recorded once (V3 of the port):
// the globals AppTheme, AccentColor and AppFont, the attributes and properties
// on <html>, the theme's variables and code rules, the events, the copies in
// localStorage and the colours painted on elements scripts colour, for
// representative themes (light, dark, banded, high contrast), accent and font
// changes, the storage event and the settings' sync.
//
// The golden (fixtures/theme-scripts-golden.json) was taken from the five
// scripts the pages loaded before V3 (accent.js, app-theme-data.js,
// app-themes.js, palette-manifest.js, app-theme.js, app-font.js); the same
// scenarios now run on theme-boot.js, which replaced them, and must give the
// same record. UPDATE_THEME_GOLDEN=1 writes the golden again. R23 deleted the
// observer that painted the elements scripts colour on the page (the views paint
// what they set, src/renderer/theme/paint.ts): the `inline` records of the
// page's elements were written again then, and only they changed; content built
// off the page (AppTheme.paint) is recorded as before.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { loadThemeScripts } = require('./helpers/theme-scripts');
const { innermostRules } = require('./helpers/stylesheet');

const GOLDEN = path.join(__dirname, 'fixtures', 'theme-scripts-golden.json');
const hash = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

/** A page of the app, with `stored` in its localStorage, and the theme scripts loaded in its head. */
function openPage(stored = {}) {
  const dom = new JSDOM('<!DOCTYPE html><html lang="en"><head></head><body></body></html>', {
    url: 'http://app.test/index.html',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const { window } = dom;
  for (const [key, value] of Object.entries(stored)) window.localStorage.setItem(key, value);
  const events = [];
  for (const type of ['app-theme-changed', 'accent-color-changed', 'app-font-changed']) {
    window.addEventListener(type, (e) => events.push(e.detail === undefined || e.detail === null ? [type] : [type, e.detail]));
  }
  loadThemeScripts(window);
  return { window, document: window.document, events };
}

/** What a rule declares, by name, the later over the earlier. */
function declarationsOf(body) {
  const found = {};
  for (const declaration of body.split(';')) {
    const at = declaration.indexOf(':');
    if (at >= 0) found[declaration.slice(0, at).trim()] = declaration.slice(at + 1).trim();
  }
  return found;
}

/** The declarations of `:root[data-app-theme] { … }` blocks, and the other rules, of the theme's <style>. */
function themeStyle(document) {
  const styles = [...document.head.querySelectorAll('style[data-app-theme-vars]')];
  if (!styles.length) return null;
  const vars = {};
  const rules = [];
  for (const style of styles) {
    for (const [head, body] of innermostRules(style.textContent)) {
      const selector = head.trim();
      if (selector === ':root[data-app-theme]') Object.assign(vars, declarationsOf(body));
      else rules.push(`${selector} { ${body.trim()} }`);
    }
  }
  const own = {};
  const sheets = {};
  for (const [name, value] of Object.entries(vars)) (name.startsWith('--axc-') ? sheets : own)[name] = value;
  return { attribute: styles.map((s) => s.dataset.appThemeVars), own, rules, sheets: hash(Object.entries(sheets).sort()), sheetCount: Object.keys(sheets).length };
}

/** The elements scripts colour, a few of them, under <body>. */
function addInline(document) {
  const box = document.createElement('div');
  box.innerHTML =
    '<span class="pane-tag" style="color: #8088ff; background: #1a1a2e;">tag</span>' +
    '<span class="proj-mark" style="--repo-color: #ff8a4c; border-color: #2a2a3e;"></span>' +
    '<svg class="gg-graph-svg"><circle fill="#5cc46a" stroke="#e0e0f4"></circle></svg>' +
    '<span class="plain" style="color: #8088ff;">left alone</span>';
  document.body.appendChild(box);
  return box;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** All one page shows of its theme, accent and fonts. */
function record(page, box) {
  const { window, document } = page;
  const root = document.documentElement;
  const attributes = {};
  for (const name of ['data-app-theme', 'data-app-theme-type', 'data-app-theme-bands', 'data-ui-font', 'data-code-font']) {
    if (root.hasAttribute(name)) attributes[name] = root.getAttribute(name);
  }
  const properties = {};
  for (const name of ['color-scheme', '--accent', '--ui-font', '--mono-font']) {
    const value = root.style.getPropertyValue(name);
    if (value) properties[name] = value;
  }
  const storage = {};
  for (let i = 0; i < window.localStorage.length; i++) {
    const key = window.localStorage.key(i);
    storage[key] = window.localStorage.getItem(key);
  }
  const { AppTheme, AccentColor, AppFont } = window;
  const theme = AppTheme.current();
  return {
    attributes,
    properties,
    style: themeStyle(document),
    storage: Object.fromEntries(Object.entries(storage).sort()),
    events: page.events.splice(0),
    appTheme: {
      current: theme ? theme.id : null,
      color: [AppTheme.color('#111118'), AppTheme.color('#8088ff', 'border-color'), AppTheme.color('rgba(255, 255, 255, 0.1)', 'background')],
      terminalPalette: AppTheme.terminalPalette() && hash(AppTheme.terminalPalette()),
      editorPalette: AppTheme.editorPalette() && hash(AppTheme.editorPalette()),
    },
    accent: { current: AccentColor.current(), chosen: AccentColor.chosen() },
    font: Object.fromEntries(AppFont.SETTINGS.map((s) => [s, AppFont.current(s)])),
    inline: box ? box.innerHTML : null,
  };
}

const SCENARIOS = {
  async "the app's own look"() {
    const page = openPage();
    const out = [record(page, addInline(page.document))];
    const { AccentColor, AppFont, AppTheme } = page.window;
    out.push({
      api: {
        accentDefault: AccentColor.DEFAULT,
        presets: AccentColor.PRESETS,
        normalize: [AccentColor.normalize('#ABCDEF'), AccentColor.normalize('red'), AccentColor.normalize(' #123456 ')],
        fontDefault: AppFont.DEFAULT,
        settings: AppFont.SETTINGS,
        choices: AppFont.SETTINGS.map((s) => AppFont.choices(s)),
        fontNormalize: [AppFont.normalize('uiFont', 'inter'), AppFont.normalize('uiFont', 'nope'), AppFont.normalize('codeFont', 'firaCode')],
        keys: Object.keys(AppTheme).sort(),
      },
    });
    return out;
  },
  async 'a light theme at start'() {
    const page = openPage({ 'axiboard.appTheme': 'light-modern' });
    return [record(page, addInline(page.document))];
  },
  async 'a dark theme, a stored accent and stored fonts at start'() {
    const page = openPage({
      'axiboard.appTheme': 'dark-modern',
      'axiboard.accentColor': '#5b9dff',
      'axiboard.uiFont': 'inter',
      'axiboard.codeFont': 'firaCode',
    });
    return [record(page, addInline(page.document))];
  },
  async 'banded and high contrast themes'() {
    const page = openPage();
    const box = addInline(page.document);
    const out = [];
    for (const id of ['light-plus', 'hc-black', 'hc-light', 'solarized-light', 'tomorrow-night-blue']) {
      page.window.AppTheme.apply(id);
      await flush();
      out.push(record(page, box));
    }
    return out;
  },
  async 'apply, accent changes and back to the default'() {
    const page = openPage();
    const box = addInline(page.document);
    const { AppTheme, AccentColor, AppFont } = page.window;
    const out = [];
    out.push(AccentColor.apply('#F06464'));
    await flush();
    out.push(record(page, box));
    AppTheme.apply('monokai');
    await flush();
    out.push(record(page, box));
    out.push(AccentColor.apply('#2fc4b2'));
    out.push(record(page, box));
    AppTheme.apply('monokai');
    out.push(record(page, box));
    AppTheme.apply('axiboard');
    await flush();
    out.push(record(page, box));
    out.push(AccentColor.apply('#8088ff'));
    out.push(AppFont.apply('codeFont', 'jetbrainsMono'), AppFont.apply('uiFont', 'nope'));
    out.push(record(page, box));
    AppTheme.apply('no-such-theme');
    out.push(record(page, box));
    return out;
  },
  async 'an element coloured after the theme, and content built off the page'() {
    const page = openPage({ 'axiboard.appTheme': 'github-light' });
    const box = addInline(page.document);
    await flush();
    const tag = box.querySelector('.pane-tag');
    tag.setAttribute('style', 'color: #5cc46a;');
    await flush();
    const off = page.document.createElement('div');
    off.innerHTML = '<i class="pm-dot" style="background: #f06464;"></i><b class="pane-sec" style="color: #e8b23a;"></b>';
    page.window.AppTheme.paint(off);
    const out = [record(page, box), off.innerHTML];
    page.window.AppTheme.apply('axiboard');
    await flush();
    const off2 = page.document.createElement('div');
    off2.innerHTML = '<i class="pm-dot" style="background: #f06464;"></i>';
    page.window.AppTheme.paint(off2);
    out.push(record(page, box), off2.innerHTML);
    return out;
  },
  async 'another window changes the settings (storage event)'() {
    const page = openPage();
    const box = addInline(page.document);
    const { window } = page;
    const out = [];
    const storage = (key, newValue) => {
      if (newValue === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, newValue);
      window.dispatchEvent(new window.StorageEvent('storage', { key, newValue }));
    };
    storage('axiboard.appTheme', 'nord');
    await flush();
    out.push(record(page, box));
    storage('axiboard.accentColor', '#e8b23a');
    out.push(record(page, box));
    storage('axiboard.uiFont', 'vscode');
    storage('axiboard.codeFont', 'inconsolata');
    out.push(record(page, box));
    storage('axiboard.appTheme', null);
    await flush();
    out.push(record(page, box));
    storage('axiboard.accentColor', null);
    storage('axiboard.uiFont', null);
    storage('something-else', 'x');
    out.push(record(page, box));
    return out;
  },
  async 'the saved settings win at start (sync)'() {
    const page = openPage({ 'axiboard.appTheme': 'dark-modern', 'axiboard.accentColor': '#5b9dff' });
    const box = addInline(page.document);
    const { AppTheme, AccentColor, AppFont } = page.window;
    const out = [];
    out.push(AccentColor.sync({ accentColor: '#2fc4b2' }));
    AppTheme.sync({ appTheme: 'ayu-mirage' });
    AppFont.sync({ uiFont: 'inter', codeFont: 'default' });
    await flush();
    out.push(record(page, box));
    out.push(AccentColor.sync({}));
    AppTheme.sync({});
    AppFont.sync(null);
    await flush();
    out.push(record(page, box));
    return out;
  },
};

test('the theme scripts give the page what they gave it before V3', async () => {
  const results = {};
  for (const [name, run] of Object.entries(SCENARIOS)) results[name] = JSON.parse(JSON.stringify(await run()));
  if (process.env.UPDATE_THEME_GOLDEN) {
    fs.writeFileSync(GOLDEN, JSON.stringify(results, null, 1) + '\n');
    return;
  }
  const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
  for (const name of Object.keys(SCENARIOS)) assert.deepEqual(results[name], golden[name], name);
});
