// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Look…, at an agent or a squad of a repository: every text it brings, whole and beside the one that is here, and then the
// import of what was shown, once it was read to its end. An agent it brings or changes waits for the user's approval on
// its page.
import { importedAgentsText } from '@axiboard/shared/agents-squads-text';
import { REPOSITORY_WORDS, type RepositoryItemKind } from '@axiboard/shared/agents-repository';
import { useMemo, useState, type ReactNode } from 'react';
import type { RepositoryLook } from '../../../../src/common/ipc/agents-repository-api';
import { attempt } from '../../ui/attempt';
import type { KeyBinding, ViewProps, ViewTarget } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message } from '../../ui/kit';
import { nameText } from '../../ui/plain-text';
import { useBusy } from '../attempt';
import { Preview } from '../away/preview';
import { ask } from './data';
import { lookPage } from './repository';

interface Asked {
  readonly repository: string;
  readonly from: string;
  readonly what: RepositoryItemKind;
  readonly id: string;
  readonly name: string;
  readonly mine: string;
}

function askedOf({ focusOn }: ViewTarget): Asked {
  const of = (key: string): string => focusOn?.[key] ?? '';
  const what = of('what') === 'squad' ? 'squad' : 'agent';
  return { repository: of('repository'), from: of('from'), what, id: of('id'), name: of('name'), mine: of('mine') };
}

interface ShownProps {
  readonly look: RepositoryLook;
  readonly asked: Asked;
  readonly replace: boolean;
  readonly focused: boolean;
  /** An import that is refused spends what was shown: it is looked at again. */
  readonly again: () => void;
}

function Shown({ look, asked, replace, focused, again }: ShownProps): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const importing = useBusy();
  const take = async (): Promise<void> => {
    const done = await attempt(dialogs, async () => {
      const imported = await ask(link, 'import-repository-item', look.token);
      dialogs.notice(nameText(importedAgentsText(imported)));
      navigation.close();
      if (asked.what === 'agent') navigation.open('agents.page', { focusOn: { id: imported.id, tab: 'overview' } });
    });
    if (!done) again();
  };
  const title = nameText(`${asked.name}, from ${asked.from}`);
  const { what, mine } = asked;
  // Made once: it is every text of every file.
  const text = useMemo(() => lookPage(look, { what, mine, replace }), [look, what, mine, replace]);
  return <Preview title={title} text={text} yes="Import" focused={focused} onYes={() => void importing.run(take)} onNo={() => navigation.close()} setIn />;
}

export function RepositoryLookView({ target, focused }: ViewProps): ReactNode {
  const { navigation } = useShell();
  const asked = askedOf(target);
  const [replace, setReplace] = useState(false);
  const { repository, what, id } = asked;
  const looked = useLoaded(`look:${repository}:${what}:${id}:${replace}`, (link) => ask(link, 'look-at-repository-item', repository, what, id, replace));
  const toggle: KeyBinding[] = asked.mine ? [{ key: 'm', label: REPOSITORY_WORDS.replace.toLowerCase(), run: () => setReplace((was) => !was) }] : [];
  // A look that a refused import spent is not shown again: only what the next one answers is.
  const shown = looked.loading || looked.error !== null ? undefined : looked.data;
  const back: KeyBinding[] = shown ? [] : [{ key: 'escape', label: 'back', run: () => navigation.close() }];
  useKeys(focused, [...toggle, ...back]);
  if (!shown) return <Message text={nameText((looked.loading ? null : looked.error) ?? REPOSITORY_WORDS.reading)} />;
  return <Shown key={shown.token} look={shown} asked={asked} replace={replace} focused={focused} again={looked.reload} />;
}
