// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialogs of a tag, with the desktop's titles, fields and words: Delete and Push.
import { firstRemote, remoteSwitches, runEach, runOnce, tickedRemotes, type ActionDialog } from './action-dialog';
import { alsoRemoteFields, alsoRemoteTargets, andOn } from './branch-dialogs';
import type { DialogFacts } from './commit-dialogs';

export function deleteTagDialog({ remotes }: DialogFacts, name: string): ActionDialog {
  return {
    title: 'Delete Tag',
    yes: 'Delete Tag',
    note: `Delete tag ${name}?`,
    fields: (values) => alsoRemoteFields(values, 'Also delete this tag on the remote(s) selected below', remotes),
    submit: async (values, acts) => {
      const deleteOnRemotes = alsoRemoteTargets(values, remotes);
      if (!(await acts.confirm('Delete Tag', `Delete tag ${name}?${andOn(deleteOnRemotes)}`, 'Delete Tag'))) return '';
      return runOnce(acts, 'deleteTag', { name, deleteOnRemotes });
    },
  };
}

export function pushTagDialog({ remotes }: DialogFacts, name: string): ActionDialog {
  return {
    title: `Push Tag ${name}`,
    yes: 'Push Tag',
    fields: () => remoteSwitches(remotes, firstRemote(remotes)),
    submit: async (values, acts) => {
      const chosen = tickedRemotes(values, remotes);
      if (!chosen.length) return 'Select at least one remote.';
      const failed = await runEach(
        acts,
        'pushTag',
        chosen.map((remote) => ({ tagName: name, remotes: [remote] })),
      );
      return failed || null;
    },
  };
}
