// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ui/icons.ts against the dictionaries it replaced: for every entry, size and class the markup is the one
// window.ICONS of icons.js (with action-icons.js) gave (recorded as hashes: ICONS_HASHES, taken from that script
// before R23g retired its frozen copy); PICONS matches the markup the legacy projects-view.js dictionary gave (captured
// into testing/golden/r20a/__goldens__/helpers-icons-all.json before R20a moved it); <Icon> draws it as innerHTML would.
// Run: npx vitest run src/renderer/ui/icons
/// <reference types="node" />
import { describe, expect, test, afterEach } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ICONS, PICONS, useActionIconSource } from './icons';
import type { IconName } from './icons';
import { Icon } from './Icon';
import { actionIconSvg } from '../../../shared/src/action-icons';
import { unchecked } from '../../../testing/stand-in';

/** The first 16 hex digits of the sha-256 of each entry's markup, for ARGS in order (from the pages' icons.js). */
const ICONS_HASHES: Record<string, string[]> = {
 "archive": [
  "6fe7322f8d5cdae4",
  "c8206b64e20b4043",
  "a2c84127a3a53c4f",
  "6fe7322f8d5cdae4"
 ],
 "launchConfig": [
  "bb8594003457548c",
  "f54c2b955e43c9ed",
  "315e56538295a3e6",
  "bb8594003457548c"
 ],
 "markUnread": [
  "43f852bc6c02ebb7",
  "0e451e64a7e22ccf",
  "8e15b8416a20f313",
  "43f852bc6c02ebb7"
 ],
 "markRead": [
  "ebcfbd4d0abf514b",
  "5aa8f0344c6ff6b8",
  "23a866cd1a5cc18c",
  "ebcfbd4d0abf514b"
 ],
 "schedule": [
  "470e5c911e712914",
  "def46637befd1ed4",
  "e5fb0dc190b1e667",
  "470e5c911e712914"
 ],
 "claude": [
  "5d729e3f078c9d93",
  "036ff65d18e594b2",
  "33f923f3980759eb",
  "ca6512ab294f9d85"
 ],
 "terminal": [
  "398bbc77e790bba7",
  "c591b36e7937a79f",
  "df0b5004bd1bb9db",
  "9fe5279418844fe7"
 ],
 "codex": [
  "92824e8b12dc7c8b",
  "7022e8d5cbd87af4",
  "3ab6709891281971",
  "37ab3acd7ce64166"
 ],
 "opencode": [
  "95cf0370aa174be1",
  "263307572b22bf8a",
  "f7e1e70b92554a39",
  "1a8316da7f9d17c5"
 ],
 "popOut": [
  "c3f0dd64ed348445",
  "facef293ce54dae4",
  "855e51c30aab7ce4",
  "c3f0dd64ed348445"
 ],
 "popIn": [
  "780f1905f497d97a",
  "da2bb154beedd332",
  "ce5251a958632402",
  "780f1905f497d97a"
 ],
 "folderSearch": [
  "a3805bd3d878ff94",
  "2b06d8ed9da11564",
  "a7e02d5385ed74f8",
  "a3805bd3d878ff94"
 ],
 "folderOpen": [
  "1a9994942f9b6a5c",
  "2f09c5f42a0056ab",
  "3c995cac61008fff",
  "1a9994942f9b6a5c"
 ],
 "fileOutput": [
  "ab4328a507e9ad6f",
  "eb85143d01224ace",
  "d9429d3264b09db5",
  "ab4328a507e9ad6f"
 ],
 "commands": [
  "a69bd76affbf51ff",
  "98053ad728cfe75c",
  "35533867e834485b",
  "a69bd76affbf51ff"
 ],
 "mic": [
  "8c6d3216097524c6",
  "b183c90d8dcc0cfd",
  "c395965d6e3c2f0b",
  "8c6d3216097524c6"
 ],
 "sparkle": [
  "387325753f5a948e",
  "76e07570c6824594",
  "1ab5b8c01be82882",
  "387325753f5a948e"
 ],
 "pin": [
  "20010be5624cfb5a",
  "ee5826371d3f1e0e",
  "cca627faa17ce593",
  "20010be5624cfb5a"
 ],
 "memory": [
  "af8c68bf25bd80ec",
  "c3144eaa4ec367a4",
  "89706028fbf36379",
  "af8c68bf25bd80ec"
 ],
 "globe": [
  "1cbe22630a14345c",
  "a28321434af865cc",
  "24f06117c4e5538d",
  "1cbe22630a14345c"
 ],
 "gear": [
  "7929a900a337a7d6",
  "194853f9e8f77b29",
  "951ba2eea8476a6e",
  "7929a900a337a7d6"
 ]
};
const ICONS_KEYS: string[] = ["archive", "launchConfig", "markUnread", "markRead", "schedule", "claude", "terminal", "codex", "opencode", "popOut", "popIn", "folderSearch", "folderOpen", "fileOutput", "commands", "mic", "sparkle", "pin", "memory", "globe", "gear"];
const sha = (markup: string) => createHash('sha256').update(markup).digest('hex').slice(0, 16);

/** The legacy PICONS' markup (names, then each icon at the default size, 10 and 18), from the R20a golden. */
const PICONS_GOLDEN = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../../testing/golden/r20a/__goldens__/helpers-icons-all.json'), 'utf8')) as {
  steps: Array<{ extra: { names: string[]; markup: Record<string, string[]> } }>;
};

const ARGS: unknown[][] = [[], [10], [16, 'cli-icon'], [undefined, 'x']];

describe('icons', () => {
  afterEach(() => useActionIconSource(null));

  test('ICONS: the same keys and markup as icons.js', () => {
    expect(Object.keys(ICONS)).toEqual(ICONS_KEYS);
    for (const [name, make] of Object.entries(unchecked<Record<string, (...a: unknown[]) => string>>(ICONS))) {
      expect(ARGS.map(args => sha(make(...args))), name).toEqual(ICONS_HASHES[name]);
    }
  });

  test('PICONS: the same keys and markup as projects-view.js', () => {
    const { names, markup } = PICONS_GOLDEN.steps[0].extra;
    expect(Object.keys(PICONS)).toEqual(names);
    for (const [name, make] of Object.entries(unchecked<Record<string, (...a: unknown[]) => string>>(PICONS))) {
      expect([make(), make(10), make(18)], name).toEqual(markup[name]);
    }
  });

  test('the three action icons are the shared drawings, and a world without them gets an empty set from the seam', () => {
    for (const name of ['folderSearch', 'folderOpen', 'fileOutput'] as const) {
      expect(ICONS[name](14), name).toBe(actionIconSvg(name, 14));
      expect(ICONS[name](14), name).toContain(`data-action-icon="${name}"`);
    }
    useActionIconSource(() => '');
    expect(ICONS.folderOpen(14)).toBe('');
    expect(ICONS.fileOutput()).toBe('');
    useActionIconSource(null);
    expect(ICONS.folderOpen(14)).toBe(actionIconSvg('folderOpen', 14));
  });

  test('<Icon> draws the markup innerHTML would', () => {
    for (const name of unchecked<IconName[]>(Object.keys(ICONS))) {
      const div = document.createElement('div');
      div.innerHTML = ICONS[name](12);
      const host = document.createElement('div');
      host.innerHTML = renderToStaticMarkup(createElement(Icon, { name, size: 12 }));
      expect(host.innerHTML, name).toBe(div.innerHTML);
    }
    expect(renderToStaticMarkup(createElement(Icon, { svg: '' }))).toBe('');
  });
});
