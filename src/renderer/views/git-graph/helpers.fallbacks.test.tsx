// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's helpers (helpers.ts) on targets that are not quite elements: what takes the keys, and the data-gg-* of the
// closest element that carries them.
import { expect, test } from 'vitest';
import { gitGraphIsEditableTarget, gitGraphReadTargetData } from './helpers';
import { callLoosely } from '../../../../testing/git-graph/kit';
import { closestFrom } from './view-values';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

wireGitGraph();

test('what takes the keys: a text field, a text area, an editable element; anything else, or nothing, does not', () => {
  expect(gitGraphIsEditableTarget(null)).toBe(false);
  expect(gitGraphIsEditableTarget(document.createElement('input'))).toBe(true);
  expect(gitGraphIsEditableTarget(document.createElement('textarea'))).toBe(true);
  expect(gitGraphIsEditableTarget(document.createElement('div'))).toBeFalsy();
  // A target that is not an element (the window, a stand-in) has no tag to read.
  expect(callLoosely(gitGraphIsEditableTarget, {})).toBeFalsy();
  expect(callLoosely(gitGraphIsEditableTarget, { isContentEditable: true })).toBe(true);
});

test('the data of the closest element that carries it, each attribute or null', () => {
  document.body.innerHTML = '<div data-gg-kind="branch" data-gg-hash="abc" data-gg-ref-name="main" data-gg-remote="origin" data-gg-ref-type="local" data-gg-file-path="a.ts"><span id="inner">x</span></div>';
  const data = gitGraphReadTargetData(document.getElementById('inner'));
  expect(data).toMatchObject({ kind: 'branch', hash: 'abc', refName: 'main', remote: 'origin', refType: 'local', filePath: 'a.ts' });
  expect(data?.el).toBe(document.querySelector('[data-gg-kind]'));
  document.body.innerHTML = '<div data-gg-kind="">x</div>';
  expect(gitGraphReadTargetData(document.querySelector('div'))).toMatchObject({ kind: null, hash: null, refName: null, remote: null, refType: null, filePath: null });
});

test('nothing carries the data when there is no element, no closest, or none above', () => {
  expect(gitGraphReadTargetData(null)).toBeNull();
  expect(gitGraphReadTargetData(undefined)).toBeNull();
  expect(callLoosely(gitGraphReadTargetData, {})).toBeNull();
  document.body.innerHTML = '<p>no data</p>';
  expect(gitGraphReadTargetData(document.querySelector('p'))).toBeNull();
});

test('an element without a dataset carries nothing readable', () => {
  const stand = { closest: () => ({ nodeName: 'g' }) };
  expect(callLoosely(gitGraphReadTargetData, stand)).toMatchObject({ kind: null, hash: null, filePath: null });
});

test('an event about something that is no element is about none', () => {
  const el = document.body.appendChild(document.createElement('div'));
  expect(closestFrom(el, 'body')).toBe(document.body);
  expect(closestFrom(document, 'body')).toBeNull();
  expect(closestFrom(null, 'body')).toBeNull();
  el.remove();
});
