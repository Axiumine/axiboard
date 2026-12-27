// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code that relied on views/sidebar/two-windows.ts's patches (R21): while the sidebar was
// detached, the main page's document and window were patched so that lookups found the sidebar in
// its window, listeners heard it too, menus opened there and confirm/alert asked there. R21b
// converted every call site (views/sidebar/page-lookups.ts, owner-document.tsx, ui/overlay-target.ts)
// and R22b removed the patches: nothing may rely on them any more. The scan finds the patterns that
// did (testing/two-windows-users.json, empty, stays empty); a file that matches fails here: use
// page-lookups.ts / owner-document.tsx or ui/overlay-target.ts. src/renderer/README.md, "Overlays and the
// detached sidebar", has the details.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DESKTOP = path.resolve(__dirname, '..');
const RENDERER = path.join(DESKTOP, 'src/renderer');
const LIST = path.join(DESKTOP, 'testing/two-windows-users.json');

// What runs in index.html's main window: not tests, not the other pages' own
// entries, not the module itself and the sidebar code that uses it on purpose.
const SKIP_DIRS = new Set(['pptx-preview', 'node_modules']);
const SKIP_FILES = new Set([
  'views/sidebar/two-windows.ts',
  'views/sidebar/owner-document.tsx',
  'views/sidebar/undock.tsx',
  'views/sidebar/sidebar-page.ts',
  'views/sidebar/install.ts',
  // R22a: renders the page's containers into <body> at install, before the bridge exists.
  'app/shell/install.ts',
  // Their one lookup (#sidebar, #sidebar-tabs) runs at start, before any detach.
  'views/sidebar/files-drop.tsx',
  'views/sidebar/tips.tsx',
]);
const OTHER_PAGES = /^(islands\/(commands|file-window|prompt-improver|stats|task-manager|web-window)\.tsx|legacy\/(?!app\.js|nav-back\.js)[^/]+\.js)$/;

// The event types two-windows.ts mirrors on window (all but the page's own on document).
const MIRRORED = 'keydown|keyup|mousedown|mouseup|mousemove|click|pointerdown|pointerup|pointermove|pointercancel|dragend|dragover|drop|blur|focus|resize|dragstart|dragenter|dragleave|contextmenu|auxclick';
const SIDEBAR =
  'sidebar|session-item|pane-session|proj-|projects-|plans-|memory-content|overview-panel|search-|files-filter|data-session-id|data-order-group|data-tab|project-task-btn|new-session-popover|donate-bar|remote-access|session-ram|slug-group|group-folders|archive-toggle|loading-status|resort-btn|session-filters|session-status|session-pinned|session-order|global-settings|task-manager-tab|si-';
const CATEGORIES = {
  // A lookup of an element that lives in the sidebar (with or without a TS type argument).
  lookups: new RegExp(`document\\.(getElementById|querySelector|querySelectorAll)(<[^>]*>)?\\(\\s*[\`'"][^\`'"]*(${SIDEBAR})`),
  // A window or document listener of a type the bridge mirrors.
  listeners: new RegExp(`\\b(document|window)\\.addEventListener\\(\\s*['"](${MIRRORED})['"]`),
  // A node put in this page's body (routed by class: menus to the sidebar window, dialogs bring main forward).
  bodyAppends: /document\.body\.(appendChild|append)\(|createPortal\([\s\S]{0,400}?document\.body\s*\)/,
  // confirm() and alert(), asked over the window the user is in.
  questions: /(^|[^.\w])(window\.)?(confirm|alert)\(\s*[`'"A-Za-z(]/m,
};

function scan() {
  const found = {};
  for (const name of Object.keys(CATEGORIES)) found[name] = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name));
        continue;
      }
      // Tests and their drivers and scenarios (they build the pages the goldens see) are not the page's code.
      if (!/\.(ts|tsx|js)$/.test(entry.name) || /\.d\.ts$|\.test\.|\.golden\.|\.scenarios\.|\.drive\./.test(entry.name)) continue;
      const file = path.join(dir, entry.name);
      const rel = path.relative(RENDERER, file).split(path.sep).join('/');
      if (SKIP_FILES.has(rel) || OTHER_PAGES.test(rel)) continue;
      const text = fs.readFileSync(file, 'utf8');
      for (const [name, pattern] of Object.entries(CATEGORIES)) if (pattern.test(text)) found[name].push(rel);
    }
  };
  walk(RENDERER);
  for (const name of Object.keys(found)) found[name].sort();
  return found;
}

test('nothing relies on the two-windows patches (they are gone)', () => {
  const found = scan();
  if (process.env.UPDATE_TWO_WINDOWS_USERS === '1' || !fs.existsSync(LIST)) {
    fs.writeFileSync(LIST, `${JSON.stringify(found, null, 2)}\n`);
  }
  const listed = JSON.parse(fs.readFileSync(LIST, 'utf8'));
  for (const name of Object.keys(CATEGORIES)) {
    assert.deepEqual(listed[name] || [], [], `testing/two-windows-users.json must stay empty (${name})`);
  }
  for (const name of Object.keys(CATEGORIES)) {
    const extra = found[name].filter((file) => !(listed[name] || []).includes(file));
    assert.deepEqual(extra, [], `new ${name} users of the two-windows patches: use views/sidebar/owner-document.tsx or ui/overlay-target.ts instead`);
    const gone = (listed[name] || []).filter((file) => !found[name].includes(file));
    assert.deepEqual(gone, [], `${name}: these no longer rely on the patches, take them off testing/two-windows-users.json`);
  }
});
