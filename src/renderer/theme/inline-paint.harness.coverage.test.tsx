// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the equivalence test's harness reads off the elements whose colours scripts set: where each is, its style, fill and stroke.
import { describe, expect, test } from 'vitest';
import { THEMES, inlineColors } from './inline-paint.harness';
import { unchecked } from '../../../testing/stand-in';

describe('inlineColors', () => {
  test('names an element by its tag and classes, with its style, fill and stroke', () => {
    const container = document.createElement('div');
    container.innerHTML = '<span class="  proj-mark  extra " style="color: #e94560">m</span><div class="gg-graph-svg"><svg><circle fill="#1a1a2e" stroke="#e94560"></circle></svg></div>';
    expect(inlineColors(container)).toEqual([
      'span.proj-mark.extra | style=color: rgb(233, 69, 96);',
      'circle | style= | fill=#1a1a2e | stroke=#e94560',
    ]);
  });

  test('an element with no class has no dot, and one with no style object reads its attribute', () => {
    const noClass = document.createElement('span');
    noClass.setAttribute('style', '--repo-color: red');
    const bare = { getAttribute: (name: string) => (name === 'style' ? 'color: red' : null), hasAttribute: () => false, tagName: 'CIRCLE', style: undefined };
    const bareWithoutStyle = { ...bare, getAttribute: () => null };
    const container = unchecked<ParentNode>({ querySelectorAll: () => [noClass, bare, bareWithoutStyle] });
    expect(inlineColors(container)).toEqual(['span | style=--repo-color: red;', 'circle | style=color: red', 'circle | style=']);
  });

  test('lists the app\'s own look and then every theme', () => {
    expect(THEMES[0]).toBe('');
    expect(THEMES.length).toBeGreaterThan(30);
  });
});
