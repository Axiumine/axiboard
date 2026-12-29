// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What changed in a project's agent setup since it was last reviewed, and marking it reviewed.
import { leavesOut } from '@axiboard/shared/agent-setup-text';
import type { DeviceAgentSetupChanges, DeviceAgentSetupFile } from '@axiboard/shared/remote/dto-agent-setup';
import type { ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { messageOf, useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message, Scroll, State, useTheme } from '../../ui/kit';

type Changes = Extract<DeviceAgentSetupChanges, { ok: true }>;

function File({ file }: { file: DeviceAgentSetupFile }): ReactNode {
  const theme = useTheme();
  const colors = { '+': theme.ok, '-': theme.danger, '~': theme.accent };
  return (
    <box flexDirection="column" flexShrink={0} paddingTop={1}>
      <text fg={theme.text}>
        <b>{file.path}</b>
        {` ${file.status}`}
      </text>
      {file.readOnComputer ? <text fg={theme.muted}>Its text is not sent here: read it on the computer.</text> : null}
      {file.reordered ? <text fg={theme.muted}>Lines were reordered</text> : null}
      {file.lines.map((line, at) => (
        <text key={at} fg={colors[line.sign]}>{`${line.sign} ${line.line ?? ''}  ${line.text}${line.sign === '~' ? ' (value changed)' : ''}`}</text>
      ))}
    </box>
  );
}

function ChangeList({ changes, focused }: { changes: Changes; focused: boolean }): ReactNode {
  const theme = useTheme();
  return (
    <Scroll focused={focused}>
      <box flexDirection="column" flexShrink={0} paddingLeft={1}>
        {changes.project ? (
          <text fg={theme.text}>
            <b>{changes.project}</b>
          </text>
        ) : null}
        <text fg={theme.muted}>Secret values are hidden. Open the file to read it.</text>
        {leavesOut(changes.files) ? <text fg={theme.warning}>Some of this is hidden or left out, and it can hold code. Read the files before you mark them as reviewed.</text> : null}
        {changes.files.length ? changes.files.map((file) => <File key={file.path} file={file} />) : <text fg={theme.muted}>Nothing has changed since you last reviewed it.</text>}
      </box>
    </Scroll>
  );
}

/** Asks, then marks the changes of this hash as reviewed. */
function useMarkReviewed(projectId: string, reload: () => void) {
  const { link, dialogs, navigation } = useShell();
  return async (changes: Changes): Promise<void> => {
    const unseen = changes.files.filter((file) => file.readOnComputer).map((file) => file.path);
    const text = unseen.length ? `You have not read ${unseen.join(', ')} here: it is read on the computer.` : 'Later warnings tell only what changes after this.';
    if (!(await dialogs.confirm({ title: 'Mark as reviewed?', text, yes: 'Mark as reviewed' }))) return;
    try {
      const answer = await link.request('accept-agent-setup', projectId, changes.hash);
      if (answer.ok) navigation.close();
    } catch (error) {
      // The list changed while it was read: show the new one.
      const changed = messageOf(error) === 'CHANGED';
      dialogs.notice(changed ? 'It changed again. Check the new list.' : `Not marked as reviewed: ${messageOf(error)}`, 'error');
      if (changed) reload();
    }
  };
}

export function SetupView({ target, focused }: ViewProps): ReactNode {
  const projectId = target.projectId ?? '';
  const loaded = useLoaded(`setup:${projectId}`, (link) => link.request('get-agent-setup-changes', projectId));
  const mark = useMarkReviewed(projectId, loaded.reload);
  const review = loaded.data?.ok && loaded.data.files.length ? loaded.data : null;
  const keys: KeyBinding[] = review ? [{ key: 'm', label: 'mark reviewed', run: () => void mark(review) }] : [];
  useKeys(focused, keys);
  return <State of={loaded}>{(data) => (data.ok ? <ChangeList changes={data} focused={focused} /> : <Message text={data.error} tone="danger" />)}</State>;
}
