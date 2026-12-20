// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import { PROVIDER_STAGES } from '../../../../shared/src/factory-settings';
import { AUTONOMY_LEVELS, MODEL_DEFAULTS, PHASE_HELP, PROVIDER_LABELS, PROVIDER_ORDER, STAGE_HELP, autonomyInfo, autonomyLabel } from '../../../../shared/src/factory-labels';
import {
  AGREE_LABEL, AUTOPILOT_POINTS, CONSENT_ROW_TEXT, CONSENT_TEXT, INTRO_TEXT, LEVEL_CHANGED, MERGE_POINTS, MERGE_RISKS, NOTHING_MARKED, TURN_OFF_TEXT, TYPED_LABEL, autonomyChange, fromLine, runLabel,
} from '../../../../shared/src/factory-consent-text';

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
    expect(autonomyChange('manual', 'assisted').points).toEqual([expect.stringMatching(/go on to the pull request/)]);
    expect(autonomyChange('assisted', 'pr').points).toEqual([expect.stringMatching(/start work by itself/)]);
    expect(autonomyChange('pr', 'merge').points).toEqual([expect.stringMatching(/merge the pull requests/)]);
  });

  test('going up several steps names each of them, with what the user must know', () => {
    const change = autonomyChange('manual', 'merge');
    expect(change.points).toHaveLength(3);
    expect(change.intro).toBe('Going up to L3 With merge changes what runs without you:');
    expect(change.typed).toBe(true);
    expect(change.extras.map(extra => extra.title)).toEqual(['While it runs by itself', 'Merging alone', 'The risks']);
    expect(change.extras[0]?.points).toBe(AUTOPILOT_POINTS);
    expect(change.extras[1]?.points).toBe(MERGE_POINTS);
    expect(change.extras[2]).toBe(MERGE_RISKS);
  });

  test('going down names what stops, and asks for nothing', () => {
    const change = autonomyChange('merge', 'manual');
    expect(change.points).toHaveLength(3);
    expect(change.intro).toBe('Going down to L0 Manual changes what stops:');
    expect(change.extras).toEqual([]);
    expect(change.typed).toBe(false);
    expect(autonomyChange('pr', 'assisted').points).toEqual([expect.stringMatching(/stop starting work by itself/)]);
  });

  test('the consent texts speak of the levels', () => {
    expect(AUTOPILOT_POINTS).toHaveLength(6);
    expect(CONSENT_TEXT.autopilot.intro).toMatch(/L2 To the pull request and L3 With merge/);
    expect(CONSENT_TEXT.merge.points).toBe(MERGE_POINTS);
    expect(CONSENT_TEXT.merge.extras).toEqual([MERGE_RISKS]);
  });
});

describe('the risks of merging alone', () => {
  test('are said in plain words, under one title, and the list of levels says in a line what L3 does', () => {
    expect(MERGE_RISKS.title).toBe('The risks');
    expect(MERGE_RISKS.points).toEqual([
      'Nobody reads a change before it is on the base branch. The reviewers are agents, and they can miss the same mistake as the builder.',
      "The checks are only as good as the project's tests: with few tests, wrong code can pass them.",
      'Other jobs build on what was merged, so a mistake found late costs more to undo.',
      'Where a merge deploys, a mistake goes live.',
      'A merge is undone with git revert. Each merge sends you a notice, unless you turned off notifications from agents.',
    ]);
    expect(MERGE_POINTS.join(' ')).not.toMatch(/\b10\b|ten /);
    expect(autonomyInfo('merge').description).toBe(
      'The full autopilot: it starts work by itself and merges the pull requests its approver lets through, with nobody reading them first, on base branches that require pull requests.',
    );
  });
});

describe('the words around the consents', () => {
  test('the introduction says what the factory does and offers to enable it', () => {
    expect(INTRO_TEXT.title).toBe('Software factory');
    expect(INTRO_TEXT.paragraphs).toHaveLength(2);
    expect(INTRO_TEXT.paragraphs[0]).toMatch(/from intake to a pull request/);
    expect(INTRO_TEXT.paragraphs[1]).toBe('Nothing runs until you enable it, and you can pause or stop it at any time.');
    expect(INTRO_TEXT.enable).toBe('Enable the factory...');
  });

  test('the buttons and the typed field have the same words everywhere', () => {
    expect(AGREE_LABEL).toBe('I agree');
    expect(TYPED_LABEL).toBe('Type the project name to confirm');
    expect(TURN_OFF_TEXT).toEqual({ button: 'Turn the factory off', question: 'Turn the factory off for this project?' });
  });

  test('the settings offer to give and to take back the typed consents, and the autopilot one only to take back', () => {
    expect(CONSENT_ROW_TEXT.map(row => row.what)).toEqual(['merge', 'unprotected', 'autopilot']);
    expect(CONSENT_ROW_TEXT.map(row => row.allow)).toEqual(['Allow merging alone...', 'Work without branch protection...', null]);
    expect(CONSENT_ROW_TEXT.map(row => row.revoke)).toEqual(['Revoke merging alone', 'Revoke working without branch protection', 'Revoke the autopilot consent']);
  });

  test('Apply and run counts the marked items, and says why it is off when none is marked', () => {
    expect(runLabel(0)).toBe('Apply and run the marked items now');
    expect(runLabel(1)).toBe('Apply and run 1 marked item now');
    expect(runLabel(2)).toBe('Apply and run 2 marked items now');
    expect(NOTHING_MARKED).toMatch(/Nothing is marked/);
    expect(LEVEL_CHANGED).toBe('The level is now');
  });

  test('the confirmation starts from where the level was', () => {
    expect(fromLine('assisted', autonomyChange('assisted', 'pr'))).toBe('From L1 Assisted. Going up to L2 To the pull request changes what runs without you:');
  });
});
