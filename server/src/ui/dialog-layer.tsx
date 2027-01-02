// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Draws the dialog that waits, with the keyboard to itself, and the notice above the status line.
import { useRenderer } from '@opentui/react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Choice } from './contract';
import { ConfirmDialog } from './dialog-confirm';
import { PromptDialog } from './dialog-prompt';
import { ReportDialog } from './dialog-report';
import type { Asked, DialogHost } from './dialog-store';
import { ShellContext, TypingContext, useShell, type Typing } from './hooks';
import { bestFirst } from './palette-model';
import { Picker } from './picker';
import { useStore } from './store';
import { useTheme } from './theme';

const matching = (choices: readonly Choice[], query: string): readonly Choice[] =>
  bestFirst(
    choices.map((choice) => ({ choice, label: choice.title, group: choice.detail ?? '' })),
    query,
  ).map((found) => found.choice);

/** The choices that match, under the one the written text makes by itself, when it makes one. */
function offered({ choices, typed }: Extract<Asked, { kind: 'pick' }>, query: string): readonly Choice[] {
  const made = query.trim() && typed ? typed(query.trim()) : null;
  const found = matching(choices, query);
  return made ? [made, ...found.filter((choice) => choice.id !== made.id)] : found;
}

function Dialog({ asked }: Readonly<{ asked: Asked }>): ReactNode {
  if (asked.kind === 'confirm') return <ConfirmDialog asked={asked} />;
  if (asked.kind === 'prompt') return <PromptDialog asked={asked} />;
  if (asked.kind === 'report') return <ReportDialog asked={asked} />;
  return <Picker title={asked.title} choicesFor={(query) => offered(asked, query)} initial={asked.initial} answer={asked.answer} />;
}

/** What is drawn above the shell has the keyboard: what is behind it has not. */
export function Above({ children }: Readonly<{ children: ReactNode }>): ReactNode {
  const shell = useShell();
  const free = useMemo(() => ({ ...shell, keysFree: true }), [shell]);
  // Its own text fields alone count: a field left behind does not keep its letters from it.
  const [typing] = useState<Typing>(() => ({ count: 0 }));
  return (
    <TypingContext.Provider value={typing}>
      <ShellContext.Provider value={free}>{children}</ShellContext.Provider>
    </TypingContext.Provider>
  );
}

function NoticeLine({ host }: Readonly<{ host: DialogHost }>): ReactNode {
  const theme = useTheme();
  const notice = useStore(host.notice);
  const renderer = useRenderer();
  // Before every handler of the key: a notice one of them raises for this very key stays.
  useEffect(() => {
    const dismiss = (): void => host.dismiss();
    renderer.keyInput.prependListener('keypress', dismiss);
    return () => {
      renderer.keyInput.off('keypress', dismiss);
    };
  }, [renderer, host]);
  if (!notice) return null;
  const error = notice.kind === 'error';
  return (
    <box position="absolute" right={0} bottom={1} zIndex={notice.kind === 'info' ? 90 : 101} maxWidth="80%" border borderStyle="rounded" borderColor={error ? theme.danger : theme.accent} backgroundColor={theme.raised} paddingLeft={1} paddingRight={1} onMouseDown={() => host.notice.set(() => null)}>
      <text fg={error ? theme.danger : theme.text}>{error ? `Error: ${notice.text}` : notice.text}</text>
    </box>
  );
}

export function DialogLayer({ host }: Readonly<{ host: DialogHost }>): ReactNode {
  const asked = useStore(host.asked)[0];
  return (
    <>
      {asked ? (
        <Above key={asked.id}>
          <Dialog asked={asked} />
        </Above>
      ) : null}
      <NoticeLine host={host} />
    </>
  );
}
