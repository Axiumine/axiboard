// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The pages' classic helper scripts (utils.js, icons.js, tool-window.js and the
// copies of shared and src/common) as the pages loaded them until R23a,
// which took their <script> tags out; since R23g no module publishes their globals
// either (the pages' code imports), and testing/page-names/app/page-globals.ts does it
// for the harnesses. The test harnesses that run a page's classic scripts in jsdom
// (testing/golden/load-legacy.js) still see the tags where they were, through
// withRemovedTags; a script that is no longer in src/renderer/legacy runs from here
// (testing/classic/<name>: the copy testing/build-classic.mjs makes for the tests from
// shared; utils.js, icons.js and tool-window.js are built from the TypeScript
// modules, testing/page-helpers.js).
const fs = require('node:fs');
const path = require('node:path');

/** Every page's script tags (src) in order, as they were before R23a. */
/** @type {Record<string, string[]>} */
const PAGE_TAGS = {
  'index': [
    'theme-boot.js',
    'islands-index.js',
    '../node_modules/@xterm/xterm/lib/xterm.js',
    '../node_modules/@xterm/addon-fit/lib/addon-fit.js',
    '../node_modules/@xterm/addon-web-links/lib/addon-web-links.js',
    '../node_modules/@xterm/addon-search/lib/addon-search.js',
    '../node_modules/@xterm/addon-unicode-graphemes/lib/addon-unicode-graphemes.js',
    '../node_modules/@xterm/addon-webgl/lib/addon-webgl.js',
    'codemirror-bundle.js',
    'text-search.js',
    'file-icon-theme.js',
    'file-icons.js',
    'git-diff-model.js',
    'git-change-actions.js',
    'action-icons.js',
    'icons.js',
    'tool-window.js',
    'jsonc-parser-bundle.js',
    'markdown-links.js',
    'file-selection.js',
    'session-config.js',
    'settings-choices.js',
    'settings-work.js',
    'settings-voice.js',
    'settings-model.js',
    'utils.js',
    'squad-presets.js',
    'command-catalog-model.js',
    'prompt-improver-model.js',
    'earlier-messages.js',
    'session-view-model.js',
    'star-tints.js',
    'pinned-order.js',
    'repo-colors.js',
    'repo-selection.js',
    'plan-parser.js',
    'snooze.js',
    'schedule-time.js',
    'project-icon.js',
    'new-project-model.js',
    'env-files-model.js',
    'knowledge-model.js',
    '../node_modules/dompurify/dist/purify.min.js',
    'actions-model.js',
    'usage-chart.js',
    'donate.js',
  ],
  'commands': [
    'theme-boot.js',
    'islands-commands.js',
    'action-icons.js',
    'icons.js',
    'session-config.js',
    'utils.js',
    'tool-window.js',
  ],
  'file-window': [
    'theme-boot.js',
    'islands-file-window.js',
    'codemirror-bundle.js',
    '../node_modules/dompurify/dist/purify.min.js',
    'action-icons.js',
    'icons.js',
    'session-config.js',
    'utils.js',
    'tool-window.js',
    'jsonc-parser-bundle.js',
    'markdown-links.js',
  ],
  'prompt-improver': [
    'theme-boot.js',
    'islands-prompt-improver.js',
    'action-icons.js',
    'icons.js',
    'session-config.js',
    'utils.js',
  ],
  'stats': [
    'theme-boot.js',
    'islands-stats.js',
    'action-icons.js',
    'icons.js',
    'session-config.js',
    'utils.js',
    'tool-window.js',
  ],
  'task-manager': [
    'theme-boot.js',
    'islands-task-manager.js',
    'action-icons.js',
    'icons.js',
    'session-config.js',
    'utils.js',
    'tool-window.js',
  ],
  'web-window': [
    'theme-boot.js',
    'islands-web-window.js',
    'action-icons.js',
    'icons.js',
    'tool-window.js',
  ],
};

/**
 * Kept on the pages: the theme and the islands bundles (their module entries since R24, put back as the classic tags
 * they were by withRemovedTags).
 * @param {string} src
 */
const kept = (src) => /^(theme-boot|islands-[\w-]+|pptx-preview-bundle)\.js$/.test(src);

/**
 * The vendor tags R24 took off the pages (xterm and its add-ons, codemirror-bundle.js, jsonc-parser-bundle.js, DOMPurify):
 * the islands entry bundles them and publishes their globals (src/renderer/app/vendors.ts). withRemovedTags puts them
 * back as they were, unmarked, so the harnesses treat them as they always did (deny, skip or run them).
 * @param {string} src
 */
const vendor = (src) => src.startsWith('../node_modules/') || /^(codemirror-bundle|jsonc-parser-bundle)\.js$/.test(src);

/**
 * R24: a page's one module script, its islands entry (<script type="module" src="./islands/<page>.tsx">), as the
 * classic tag of the bundle it builds to (<script src="islands-<page>.js">), which the harnesses build in memory.
 * @param {string} html
 */
const classicIslandsTag = (html) => html.replace(
  /<script\b[^>]*\btype="module"[^>]*\bsrc="\.\/islands\/([\w-]+)\.tsx?"[^>]*>\s*<\/script\s*>/g,
  (/** @type {string} */ _all, /** @type {string} */ page) => `<script src="islands-${page}.js"></script>`,
);

/** @param {string} page */
const tagsOf = (page) => PAGE_TAGS[page.replace(/\.html$/, '')];

/**
 * The srcs R23a took off `page`, in tag order.
 * @param {string} page
 */
function removedTags(page) {
  return (tagsOf(page) || []).filter(src => !kept(src) && !vendor(src));
}

/** @param {string} s */
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** @param {string} src */
const tagRe = (src) => new RegExp(`<script\\b[^>]*\\bsrc=["']${escapeRe(src)}["'][^>]*>\\s*</script\\s*>`);

/**
 * The page's HTML with the tags R23a removed put back where they were (each
 * right after the tag it followed), marked data-r23a, and those R24 removed:
 * its islands entry as the classic tag of its bundle, its vendor tags
 * unmarked. A tag the page still has stays as it is.
 * @param {string} html
 * @param {string} page
 */
function withRemovedTags(html, page) {
  return restoreTags(html, page, src => !kept(src));
}

/**
 * The page's HTML as it was before R24 only: its islands entry as the classic tag of its bundle, its vendor tags
 * back where they were (unmarked); the helper tags R23a removed stay out. For the harnesses that run a page with
 * its islands bundle and no R23a tags (testing/golden/r22a/app-page.js).
 * @param {string} html
 * @param {string} page
 */
function withVendorTags(html, page) {
  return restoreTags(html, page, vendor);
}

/**
 * `html` with its islands entry as a classic tag and the tags of `page` that `restore` names and the page no longer
 * has put back, each right after the tag before it (present or put back): the R23a ones marked data-r23a.
 * @param {string} html
 * @param {string} page
 * @param {(src: string) => boolean} restore
 */
function restoreTags(html, page, restore) {
  html = classicIslandsTag(html);
  const all = tagsOf(page);
  if (!all) return html;
  /** @type {string | null} */
  let prev = null;
  for (const src of all) {
    const here = tagRe(src).exec(html);
    if (!here && restore(src) && prev) {
      const after = tagRe(prev).exec(html);
      if (after) {
        const at = after.index + after[0].length;
        html = `${html.slice(0, at)}\n  <script src="${src}"${vendor(src) ? '' : ' data-r23a'}></script>${html.slice(at)}`;
      }
    }
    if (here || restore(src)) prev = src;
  }
  return html;
}

const CLASSIC_DIR = __dirname;
// utils.js, icons.js and tool-window.js are generated from the TypeScript modules (testing/page-helpers.js).
const { helperFile } = require('../page-helpers');

/**
 * testing/classic/<name>: the classic script a test runs in place of one the pages no longer load.
 * @param {string} name
 */
const classicFile = (name) => helperFile(name) ?? path.join(CLASSIC_DIR, name);

/**
 * `name` in the legacy pages' folder `dir` (src/renderer/legacy) when it is
 * there, else its copy in testing/classic (a helper R23a took off the pages):
 * for the tests that read the pages' classic scripts by file.
 * @param {string} dir
 * @param {...string} parts
 */
function legacyOrClassic(dir, ...parts) {
  const inLegacy = path.join(dir, ...parts);
  if (fs.existsSync(inLegacy)) return inLegacy;
  const generated = helperFile(parts.join('/'));
  if (generated) return generated;
  const classic = path.join(CLASSIC_DIR, ...parts);
  return fs.existsSync(classic) ? classic : inLegacy;
}

/**
 * Classic scripts the pages loaded that are generated as modules now: their
 * classic text, made from the module (file-icon-theme.js: the theme of
 * src/renderer/ui/file-icon-theme.generated.ts on window, as the script set it).
 * @type {Record<string, () => string>}
 */
const BUILT_CLASSIC = {
  'file-icon-theme.js': () => {
    const source = fs.readFileSync(path.join(__dirname, '../../src/renderer/ui/file-icon-theme.generated.ts'), 'utf8');
    const json = source.slice(source.indexOf('= {') + 2, source.lastIndexOf(';'));
    return `window.FILE_ICON_THEME = ${json};\n`;
  },
};

module.exports = { PAGE_TAGS, removedTags, withRemovedTags, withVendorTags, classicFile, legacyOrClassic, CLASSIC_DIR, BUILT_CLASSIC };
