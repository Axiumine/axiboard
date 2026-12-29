// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Improve a prompt for a session (the phone's "✦"): write it, have the session's CLI rewrite it, then put it into the
// session, where nothing is sent until the user does.
import type { ReactNode } from 'react';
import { canImprove, engineOf } from '@axiboard/shared/prompt-improver-button';
import { cliLabel } from '@axiboard/shared/prompt-improver-model';
import type { PromptImproverSettings } from '@axiboard/shared/prompt-improver-model';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message, State } from '../../ui/state';
import { TextField } from '../../ui/text-field';
import type { Link } from '../../link/link';
import { readImprover } from './data';
import { useRunView } from './use-run-view';
import { sessionOf } from '../../ui/target';

interface Session {
  readonly type?: string;
  readonly runtime?: string | null;
}

async function readSession(link: Link, sessionId: string): Promise<Session | null> {
  const { projects } = await link.request('get-project-tree', false);
  return projects.flatMap((project) => project.sessions).find((session) => session.sessionId === sessionId) ?? null;
}

interface EditorProps {
  readonly sessionId: string;
  readonly runtime: string | null | undefined;
  readonly settings: PromptImproverSettings;
  readonly focused: boolean;
}

function Editor(props: EditorProps): ReactNode {
  const view = useRunView(props);
  const engine = cliLabel(engineOf(props.settings, props.runtime));
  const said = view.step.phase === 'running' ? `Improving with ${engine}…` : `Write the prompt; ctrl+r has ${engine} rewrite it.`;
  return (
    <>
      <Message text={said} />
      <box flexDirection="row" flexShrink={0} paddingLeft={1} paddingRight={1}>
        <TextField key={view.version} value={view.text} onChange={view.write} focused={props.focused && view.writing} multiline placeholder="The prompt" />
      </box>
      {view.step.phase === 'done' ? <Message text="Rewritten. ctrl+z puts your text back." tone="ok" /> : null}
    </>
  );
}

function Refused({ focused }: Readonly<{ focused: boolean }>): ReactNode {
  const { navigation } = useShell();
  useKeys(focused, [{ key: 'p', label: 'settings', run: () => navigation.open('prompt-improver.settings', {}) }]);
  return <Message text="The prompt improver is off, or this session has no CLI it can use. Press p for its settings." />;
}

export function RunView({ target, focused }: ViewProps): ReactNode {
  const sessionId = sessionOf(target);
  const info = useLoaded('prompt-improver', readImprover, ['prompt-improver-settings-changed']);
  const session = useLoaded(`prompt-improver-session:${sessionId}`, (link) => readSession(link, sessionId));
  if (session.error) return <Message text={session.error} tone="danger" />;
  if (session.data === undefined) return <Message text="Loading…" />;
  const found = session.data;
  return <State of={info}>{({ settings }) => (canImprove(found, settings) ? <Editor sessionId={sessionId} runtime={found?.runtime} settings={settings} focused={focused} /> : <Refused focused={focused} />)}</State>;
}
