// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Preload: the local.sh of the project folder and of each attached folder, its values hidden until asked.
import { useState, type ReactNode } from 'react';
import { envNeedsIgnore, envRows, type EnvRow } from '@axiboard/shared/env-rows';
import { ENV_RULES, loadOrderText } from '@axiboard/shared/env-files-model';
import type { Link } from '../../link/link';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { messageOf, useKeys, useLoaded, useShell } from '../../ui/hooks';
import { act, CodeText, List, Message, Scroll, Split, State, type ListRow } from '../../ui/kit';
import { StaleSessions } from '../projects/stale-sessions';
import { maskEnv } from './env-mask';
import { readProject } from './project';
import { projectOf } from '../../ui/target';

interface Env {
  readonly fileName: string;
  readonly rows: readonly EnvRow[];
}

export async function readEnv(link: Link, projectId: string): Promise<Env> {
  const [project, files] = await Promise.all([readProject(link, projectId), act(link, 'project-env-files', projectId)]);
  return { fileName: files.fileName, rows: envRows(project, files.entries) };
}

function envRow(row: EnvRow, fileName: string): ListRow {
  if (!row.exists) return { title: row.label, detail: `No ${fileName}`, mark: '+', tone: 'muted' };
  const warns = envNeedsIgnore(row);
  return { title: row.label, detail: warns ? 'Not ignored' : undefined, mark: warns ? '!' : '●', tone: warns ? 'warning' : 'ok' };
}

/** Beside the list: when the file is loaded, whether Git would commit it, and what it says. */
function Preview({ row, fileName, shown }: Readonly<{ row: EnvRow; fileName: string; shown: boolean }>): ReactNode {
  const file = useLoaded(row.path, (link) => act(link, 'read-project-file', row.path, fileName));
  const show = ({ content = '' }: { content?: string }): ReactNode => <CodeText content={shown ? content : maskEnv(content)} path={fileName} focused={false} />;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={loadOrderText(row.kind)} />
      {envNeedsIgnore(row) ? <Message text="Not ignored by Git: it could be committed." tone="warning" /> : null}
      <State of={file}>{show}</State>
    </box>
  );
}

function useEnvKeys(focused: boolean, projectId: string, { row, fileName, reload, toggle }: { row: EnvRow | undefined; fileName: string; reload: () => void; toggle: () => void }): void {
  const { link, dialogs, navigation } = useShell();
  const edit = (): void => row && navigation.open('files.editor', { projectId, folder: row.path, focusOn: { path: fileName } });
  const run = (method: 'create-project-env-file' | 'exclude-project-env-file', then: () => void): void => {
    if (!row) return;
    act(link, method, projectId, row.path).then(
      () => {
        reload();
        then();
      },
      (error: unknown) => dialogs.notice(messageOf(error), 'error'),
    );
  };
  const keys: KeyBinding[] = [{ key: 'shift+r', run: reload }];
  if (row?.exists) keys.push({ key: 'e', label: 'edit', run: edit }, { key: 'v', label: 'show values', run: toggle });
  else keys.push({ key: 'n', label: `create ${fileName}`, run: () => run('create-project-env-file', edit) });
  if (row && envNeedsIgnore(row)) keys.push({ key: 'i', label: 'ignore in this clone', run: () => run('exclude-project-env-file', () => {}) });
  useKeys(focused, keys);
}

function Files({ env, projectId, focused, reload }: Readonly<{ env: Env; projectId: string; focused: boolean; reload: () => void }>): ReactNode {
  const { navigation } = useShell();
  const [selected, setSelected] = useState<string | null>(null);
  // The path whose values show: moving to another file hides them again.
  const [shown, setShown] = useState<string | null>(null);
  const row = env.rows.find((one) => one.path === selected) ?? env.rows[0];
  const path = row?.path ?? null;
  useEnvKeys(focused, projectId, { row, fileName: env.fileName, reload, toggle: () => setShown((was) => (was === path ? null : path)) });
  const open = (one: EnvRow): void => {
    if (one.exists) navigation.open('files.editor', { projectId, folder: one.path, focusOn: { path: env.fileName } });
  };
  const list = <List items={env.rows} keyOf={(one) => one.path} row={(one) => envRow(one, env.fileName)} selected={selected} onSelect={(one) => setSelected(one.path)} onOpen={open} focused={focused} empty="No folders." />;
  const preview = row?.exists ? <Preview key={row.path} row={row} fileName={env.fileName} shown={shown === row.path} /> : <Message text={`No ${env.fileName} yet`} />;
  return <Split left={list} right={preview} side="left" ratio={0.45} />;
}

/** The desktop's rules of what a session loads, shown when asked: they would fill a small screen. */
function Rules(): ReactNode {
  return (
    <Scroll focused>
      <box flexDirection="column" flexShrink={0}>
        <Message text="How the files load" tone="accent" />
        {ENV_RULES.map((rule) => (
          <Message key={rule} text={`• ${rule}`} />
        ))}
      </box>
    </Scroll>
  );
}

export function EnvView({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const env = useLoaded(projectId, (link) => readEnv(link, projectId), ['projects-changed']);
  const [rules, setRules] = useState(false);
  useKeys(focused, [{ key: 'h', label: rules ? 'files' : 'how they load', run: () => setRules((was) => !was) }]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {rules ? <Rules /> : null}
      <box visible={!rules} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
        <State of={env}>{(data) => <Files env={data} projectId={projectId} focused={focused && !rules} reload={env.reload} />}</State>
        <StaleSessions projectId={projectId} focused={focused && !rules} />
      </box>
    </box>
  );
}
