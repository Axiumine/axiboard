// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview's Code graph card (#ws-kn-card) starts hidden and stays hidden until
// knRenderSideCard has its content, or for good when the graph is off. `.ws-card`
// sets display: flex, which beats the [hidden] attribute: without `.ws-card[hidden]`
// the hidden card still showed as an empty 8 px box (its padding and border) while
// the status loaded and in every project with the graph off (boot check P0, FIX-5).
/// <reference types="node" />
import { afterEach, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { must } from '../../../../testing/dom-query';

const STYLE = readFileSync(join(__dirname, '../../legacy/style.css'), 'utf8');

afterEach(() => { document.head.innerHTML = ''; });

/** The rules of style.css, in order, as the page's CSSOM reads them. */
function styleRules(): CSSStyleRule[] {
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);
  return [...must(style.sheet, 'sheet').cssRules].filter((r): r is CSSStyleRule => r instanceof CSSStyleRule);
}

// jsdom gives [hidden] display: none whatever the author styles say, so the cascade
// itself cannot be checked here: the test holds the rule that fixes it in Chromium.
test('style.css hides a hidden .ws-card, after the rule that makes .ws-card flex', () => {
  const rules = styleRules();
  const card = rules.findIndex(r => r.selectorText === '.ws-card');
  const hidden = rules.findIndex(r => r.selectorText.split(',').map(x => x.trim()).includes('.ws-card[hidden]'));
  expect(rules[card]?.style.display).toBe('flex');
  expect(hidden).toBeGreaterThan(card);
  expect(rules[hidden].style.display).toBe('none');
});
