// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The prompt improver's settings, as the computer keeps them: on or off, the question first, the CLI that rewrites,
// the context, a model per CLI, the time limit and the improver prompt. Each change is saved at once.
import type { ReactNode } from 'react';
import { IMPROVER_INTRO } from '@axiboard/shared/prompt-improver-rows';
import type { PromptImproverInfo } from '@axiboard/shared/remote/dto-review';
import type { Dialogs, ViewProps } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { State } from '../../ui/state';
import { textRows } from '../knowledge/rows';
import type { Row, Section } from '../knowledge/rows';
import { SectionList, useSectionCursor, wrap } from '../knowledge/section-list';
import { useRun } from '../knowledge/use-actions';
import { readImprover, saveImprover } from './data';
import type { SettingsChanges } from './data';
import { improverRows, templateHelp, templateTrouble } from './rows';
import type { Edit, ImproverRow } from './rows';

/** Asks for the improver prompt until it can be saved or is left. */
async function template(dialogs: Dialogs, edit: Extract<Edit, { kind: 'template' }>, draft: string): Promise<SettingsChanges | null> {
  const typed = await dialogs.prompt({ title: 'Improver prompt', verb: 'save', initial: draft, multiline: true });
  if (typed === null) return null;
  const trouble = templateTrouble(typed);
  if (!trouble) return edit.changes(typed);
  dialogs.notice(trouble, 'error');
  return template(dialogs, edit, typed);
}

/** What editing a row saves; null when it is left or what was typed cannot be. */
async function changesOf(dialogs: Dialogs, { title, edit }: ImproverRow): Promise<SettingsChanges | null> {
  if (edit.kind === 'toggle') return edit.changes;
  if (edit.kind === 'template') return template(dialogs, edit, edit.current);
  if (edit.kind === 'pick') {
    const picked = await dialogs.pick({ title, choices: edit.choices, initial: edit.current });
    return picked === null ? null : edit.changes(picked);
  }
  const text = await dialogs.prompt({ title, label: 'A whole number', verb: 'save', initial: String(edit.current) });
  if (text === null) return null;
  const changes = edit.changes(text);
  if (!changes) dialogs.notice('Write a whole number', 'error');
  return changes;
}

function Rows({ info, focused, reload }: Readonly<{ info: PromptImproverInfo; focused: boolean; reload: () => void }>): ReactNode {
  const { link, dialogs } = useShell();
  const run = useRun();
  const rows = improverRows(info);
  const help = templateHelp(info).flatMap((line) => wrap(line));
  const sections: Section[] = [
    { id: 'settings', title: 'Prompt improver', note: IMPROVER_INTRO, rows },
    { id: 'placeholders', title: 'In the improver prompt', rows: textRows(help, 'help') },
  ];
  const cursor = useSectionCursor(sections);
  const open = (row: Row): void => {
    // A row of the help below is none of the settings: nothing opens.
    for (const found of rows.filter((one) => one.id === row.id)) {
      run(async () => {
        const changes = await changesOf(dialogs, found);
        if (!changes) return;
        await saveImprover(link, changes);
        reload();
      });
    }
  };
  return <SectionList cursor={cursor} focused={focused} onOpen={open} />;
}

export function SettingsView({ focused }: ViewProps): ReactNode {
  const info = useLoaded('prompt-improver', readImprover, ['prompt-improver-settings-changed']);
  return <State of={info}>{(data) => <Rows info={data} focused={focused} reload={info.reload} />}</State>;
}
