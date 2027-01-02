// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { githubIssue, githubMessage, gitlabIssue, gitlabMessage } from '../testing';
import { githubTexts, GITHUB_CHANGES, gitlabChanges, gitlabTexts, isDescription } from '../texts';

describe('the texts of an issue', () => {
  it('are its description and its comments, with what the account may do with each', () => {
    const event = { kind: 'event', type: 'closed', actor: 'ann', createdAt: null } as const;
    const texts = githubTexts(githubIssue(), [githubMessage('IC_1', { can: { update: false, delete: true, minimize: true, react: false } }), event]);
    expect(texts.map((text) => [text.key, isDescription(text), text.can])).toEqual([
      // An issue is not deleted or hidden as a comment is.
      ['description', true, { update: true, delete: false, hide: false, react: true }],
      ['mIC_1', false, { update: false, delete: true, hide: true, react: false }],
    ]);
    expect(githubTexts(githubIssue({ message: null }), [])).toEqual([]);
    const notes = gitlabTexts(gitlabIssue({ can: { ...gitlabIssue().can, update: false } }), [gitlabMessage('31'), { ...event, type: 'closed' }]);
    expect(notes.map((text) => [text.key, text.can.update, text.can.delete, text.can.hide])).toEqual([
      ['description', false, false, false],
      ['m31', true, true, false],
    ]);
  });

  it('name a reaction that is not in the menu as the service does', () => {
    const [, github] = githubTexts(githubIssue(), [githubMessage('IC_1', { reactions: [{ content: 'NEW_ONE' as 'HEART', count: 1, mine: false }] })]);
    expect(github?.reactions).toEqual([{ name: 'NEW_ONE', emoji: 'NEW_ONE', count: 1, isMine: false }]);
    const [, gitlab] = gitlabTexts(gitlabIssue(), [gitlabMessage('31', { reactions: [{ name: '100', count: 2, mine: true, mineId: null, users: [] }] })]);
    expect(gitlab?.reactions).toEqual([{ name: '100', emoji: ':100:', count: 2, isMine: true }]);
    // Without its id it cannot be taken back: it is given, and GitLab says it is there already.
    expect(gitlabChanges(12).react(gitlab!, '100')).toEqual({ kind: 'react', number: 12, name: '100', noteId: 31 });
  });

  it('are changed with the names each service knows', () => {
    const [description, comment] = githubTexts(githubIssue(), [githubMessage('IC_1', { reactions: [{ content: 'EYES', count: 1, mine: false }] })]);
    expect(GITHUB_CHANGES.react(comment!, 'EYES')).toEqual({ kind: 'react', subjectId: 'IC_1', content: 'EYES' });
    expect(GITHUB_CHANGES.react(description!, 'HEART')).toEqual({ kind: 'react', subjectId: 'I_12', content: 'HEART' });
    expect(gitlabChanges(12).hide).toBeUndefined();
  });
});
