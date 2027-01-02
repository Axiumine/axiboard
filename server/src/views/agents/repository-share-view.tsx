// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Share in a repository…, and Write… in the list: which repository, every file that would be new, changed or taken out,
// the folder and the branch they go to and what stops it, before anything is written. The files go in the working copy;
// git is the user's, whose changes of that folder are opened afterwards.
import { placeText, writtenText, REPOSITORY_WORDS, type RepositoryAgents, type RepositoryItemKind, type RepositoryWritePreview } from '@axiboard/shared/agents-repository';
import { useMemo, useState, type ReactNode } from 'react';
import type { RepositoryWritten } from '../../../../src/common/ipc/agents-repository-api';
import { present } from '../../../../src/common/present';
import { attempt } from '../../ui/attempt';
import type { KeyBinding, ViewProps, ViewTarget } from '../../ui/contract';
import { useKeys, useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { Message } from '../../ui/kit';
import { nameText } from '../../ui/plain-text';
import { useBusy } from '../attempt';
import { Preview } from '../away/preview';
import { ask } from './data';
import { PlainDetail } from './read-page';
import { readRepositories, sharePage, type SharedOne } from './repository';

interface Asked {
  readonly shared: SharedOne;
  /** The one to write in; '' when the user chooses it. */
  readonly given: string;
}

function askedOf({ focusOn }: ViewTarget): Asked {
  const of = (key: string): string => focusOn?.[key] ?? '';
  const what: RepositoryItemKind = of('what') === 'squad' ? 'squad' : 'agent';
  return { shared: { what, id: of('id'), name: of('name') }, given: of('repository') };
}

const isFollowed = ({ items }: RepositoryAgents, { what, id }: SharedOne): boolean => items.some((item) => item.what === what && item.state !== 'another' && item.here?.id === id);

/** The one the user picked, else the only one there is, else the one that has it already. */
function chosenOf(all: readonly RepositoryAgents[], picked: string, shared: SharedOne): RepositoryAgents | undefined {
  if (picked) return all.find(({ repository }) => repository === picked);
  return all.length === 1 ? all[0] : all.find((one) => isFollowed(one, shared));
}

interface Share {
  readonly listed: Loaded<RepositoryAgents[]>;
  readonly all: readonly RepositoryAgents[];
  readonly chosen: RepositoryAgents | undefined;
  readonly preview: Loaded<RepositoryWritePreview | null>;
  readonly pick: (repository: string) => void;
}

/** The repositories, the one to write in, and what a write in it would change: nothing is asked of one that cannot be read. */
function useShare({ shared, given }: Asked): Share {
  const [picked, pick] = useState('');
  const listed = useLoaded('share-repositories', readRepositories);
  const all = listed.data ?? [];
  const chosen = chosenOf(all, given || picked, shared);
  const at = chosen && !chosen.problem ? chosen.repository : '';
  const { what, id } = shared;
  const preview = useLoaded(`share:${at}:${what}:${id}`, async (link) => (at ? await ask(link, 'preview-repository-write', at, what, id) : null));
  return { listed, all, chosen, preview, pick };
}

/** What is said while there is no preview to show. */
function statusOf({ listed, all, chosen, preview }: Share): string {
  if (listed.loading) return REPOSITORY_WORDS.reading;
  if (listed.error) return listed.error;
  if (!chosen) return all.length ? `${REPOSITORY_WORDS.pick} (c)` : REPOSITORY_WORDS.noRepository;
  return chosen.problem || ((preview.loading ? null : preview.error) ?? REPOSITORY_WORDS.reading);
}

function useChooseKey(active: boolean, { all, chosen, pick }: Share): KeyBinding[] {
  const { dialogs } = useShell();
  const choose = async (): Promise<void> => {
    const choices = all.map((one) => ({ id: one.repository, title: nameText(one.name), detail: nameText(placeText(one)) }));
    const repository = await dialogs.pick({ title: REPOSITORY_WORDS.repository, choices, initial: chosen?.repository ?? '' });
    if (repository !== null) pick(repository);
  };
  return active && all.length ? [{ key: 'c', label: 'repository', run: () => void choose() }] : [];
}

type Written = RepositoryWritten & { readonly branch: string };

function Done({ written, focused }: Readonly<{ written: Written; focused: boolean }>): ReactNode {
  const { navigation } = useShell();
  const { folder, files, branch } = written;
  // A folder outside git has no changes to show.
  const projectId = files && branch ? written.projectId : null;
  const changes = (project: string): KeyBinding => ({
    key: 'return',
    label: REPOSITORY_WORDS.changes.toLowerCase(),
    run: () => {
      navigation.close();
      navigation.open('git.changes', { projectId: project, folder });
    },
  });
  useKeys(focused, [...(projectId === null ? [] : [changes(projectId)]), { key: 'escape', label: 'close', run: () => navigation.close() }]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={writtenText({ folder: nameText(folder), files })} />
      {projectId === null ? null : <Message text={`Enter: ${REPOSITORY_WORDS.changes}`} tone="accent" />}
    </box>
  );
}

interface ShownProps {
  readonly title: string;
  readonly repository: string;
  readonly preview: RepositoryWritePreview;
  readonly focused: boolean;
  readonly onWritten: (written: Written) => void;
  /** A write that is refused spends what was shown: it is read again. */
  readonly again: () => void;
}

function Shown({ title, repository, preview, focused, onWritten, again }: ShownProps): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const writing = useBusy();
  const { token: seen, branch } = preview;
  const text = useMemo(() => sharePage(repository, preview), [repository, preview]);
  const close = (): void => navigation.close();
  if (seen === null) return <PlainDetail title={title} text={text} focused={focused} close={close} setIn />;
  const write = async (): Promise<void> => {
    const done = await attempt(dialogs, async () => onWritten({ ...(await ask(link, 'write-repository-files', seen)), branch }));
    if (!done) again();
  };
  return <Preview title={title} text={text} yes="Write" focused={focused} onYes={() => void writing.run(write)} onNo={close} setIn />;
}

export function RepositoryShareView({ target, focused }: ViewProps): ReactNode {
  const { navigation } = useShell();
  const asked = askedOf(target);
  const share = useShare(asked);
  const [written, setWritten] = useState<Written | null>(null);
  const { preview } = share;
  // A preview that a refused write spent is not shown again: only what the next one answers is.
  const shown = written || preview.loading || preview.error !== null ? null : preview.data;
  const choose = useChooseKey(!written && !asked.given, share);
  const back: KeyBinding[] = written || shown ? [] : [{ key: 'escape', label: 'back', run: () => navigation.close() }];
  useKeys(focused, [...choose, ...back]);
  if (written) return <Done written={written} focused={focused} />;
  if (!shown) return <Message text={nameText(statusOf(share))} />;
  const title = nameText(`Share ${asked.shared.name} in a repository`);
  return <Shown key={shown.token} title={title} repository={present(share.chosen, 'the repository of the preview').name} preview={shown} focused={focused} onWritten={setWritten} again={preview.reload} />;
}
