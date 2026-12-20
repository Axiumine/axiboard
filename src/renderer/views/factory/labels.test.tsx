// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import { PROVIDER_STAGES } from '../../../../shared/src/factory-settings';
import { AUTONOMY_LEVELS, MODEL_DEFAULTS, PHASE_HELP, PROVIDER_LABELS, PROVIDER_ORDER, STAGE_HELP, autonomyInfo, autonomyLabel } from '../../../../shared/src/factory-labels';
import { AUTOPILOT_POINTS, CONSENT_TEXT, MERGE_POINTS, autonomyChange } from '../../../../shared/src/factory-consent-text';

describe('the levels of autonomy', () => {
  test('are four, from L0 to L3, each with its words', () => {
    expect(AUTONOMY_LEVELS.map(level => autonomyLabel(level.value))).toEqual(['L0 Manual', 'L1 Assisted', 'L2 To the pull request', 'L3 With merge']);
    expect(autonomyInfo('merge').description).toMatch(/full autopilot/);
    expect(AUTONOMY_LEVELS.every(level => level.description.length > 40)).toBe(true);
  });
});

describe('the phases', () => {
  test('say what they are for, and which model they start with', () => {
    expect(Object.keys(PHASE_HELP)).toEqual(['intake', 'spec', 'build', 'approve']);
    expect(PHASE_HELP.intake).toMatch(/one question/);
    expect(PHASE_HELP.approve).toMatch(/chosen by the risk/);
    expect(MODEL_DEFAULTS).toEqual({ intake: 'opus', spec: 'opus', build: 'sonnet', approve: 'opus' });
  });
});

describe('the stages that have a provider', () => {
  test('are five, review included, each with what it is for', () => {
    expect(PROVIDER_STAGES).toEqual(['intake', 'spec', 'build', 'review', 'approve']);
    expect(PROVIDER_STAGES.every(stage => STAGE_HELP[stage].length > 20)).toBe(true);
    expect(STAGE_HELP.build).toBe(PHASE_HELP.build);
    expect(STAGE_HELP.review).toMatch(/every reviewer/);
  });

  test('name their providers, Claude Code first', () => {
    expect(PROVIDER_ORDER.map(provider => PROVIDER_LABELS[provider])).toEqual(['Claude Code', 'Codex', 'OpenCode']);
  });
});

describe('what a change of level does', () => {
  test('going up one step names only what that step gives', () => {
    expect(autonomyChange('manual', 'assisted', 0).points).toEqual([expect.stringMatching(/go on to the pull request/)]);
    expect(autonomyChange('assisted', 'pr', 0).points).toEqual([expect.stringMatching(/start work by itself/)]);
    expect(autonomyChange('pr', 'merge', 0).points).toEqual([expect.stringMatching(/merge the pull requests/)]);
  });

  test('going up several steps names each of them, with what the user must know', () => {
    const change = autonomyChange('manual', 'merge', 3);
    expect(change.points).toHaveLength(3);
    expect(change.intro).toBe('Going up to L3 With merge changes what runs without you:');
    expect(change.typed).toBe(true);
    expect(change.extras.map(extra => extra.title)).toEqual(['While it runs by itself', 'Merging alone']);
    expect(change.extras[0]?.points).toBe(AUTOPILOT_POINTS);
    expect(change.extras[1]?.points).toEqual([...MERGE_POINTS, 'Jobs of this project merged so far: 3 of 10.']);
  });

  test('going down names what stops, and asks for nothing', () => {
    const change = autonomyChange('merge', 'manual', 20);
    expect(change.points).toHaveLength(3);
    expect(change.intro).toBe('Going down to L0 Manual changes what stops:');
    expect(change.extras).toEqual([]);
    expect(change.typed).toBe(false);
    expect(autonomyChange('pr', 'assisted', 0).points).toEqual([expect.stringMatching(/stop starting work by itself/)]);
  });

  test('the consent texts speak of the levels', () => {
    expect(AUTOPILOT_POINTS).toHaveLength(6);
    expect(CONSENT_TEXT.autopilot.intro).toMatch(/L2 To the pull request and L3 With merge/);
    expect(CONSENT_TEXT.merge.points).toBe(MERGE_POINTS);
  });
});
