// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Start from" in the editor of a new task, as on the desktop: a template fills only what the user did not write, says
// what it asks of the agent, and keeps no condition that could not be checked where the task would run.
import { BLANK, canBeChecked, TEMPLATES, templateNote, withoutCondition, type TemplateFill } from '@axiboard/shared/schedule-templates';
import { useRef, useState } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import type { Draft } from './use-draft';

interface TemplatesAsked {
  readonly focused: boolean;
  /** Only a new task that was not opened for something starts from a template. */
  readonly offered: boolean;
  readonly draft: Draft;
  /** Conditions can be set and checked here. */
  readonly canSet: boolean;
  readonly conditionsOff: boolean;
  /** Where the task would run, on the track given. */
  readonly place: (track: string) => Record<string, unknown>;
}

export interface Templates {
  /** What is said of the template chosen; '' with none. */
  readonly note: string;
  /** What it waits for is being tried where the task would run: it is not saved before that is known. */
  readonly checking: boolean;
  readonly keys: readonly KeyBinding[];
  /** The task moved to another track: what can be checked there may differ. */
  readonly again: (track: string) => void;
}

interface Chosen {
  readonly picked: string;
  readonly checking: boolean;
  /** No condition was added. */
  readonly plain: boolean;
  /** The prompt the template filled. */
  readonly prompt: string;
}

const NONE: Chosen = { picked: '', checking: false, plain: false, prompt: '' };

/** Puts the template in the form; a condition is checked where the task would run, and dropped when it cannot be. */
function useChoose({ draft, canSet, place }: TemplatesAsked) {
  const { link } = useShell();
  const [chosen, setChosen] = useState(NONE);
  const filled = useRef<TemplateFill>(BLANK);
  /** The number of the last check asked: an older one fills nothing. */
  const asked = useRef(0);
  const fill = (next: TemplateFill): void => {
    draft.fill(next, filled.current);
    filled.current = next;
  };
  const verify = async (mine: number, template: TemplateFill, track: string): Promise<void> => {
    const usable = await link.request('test-schedule-check', { ...place(track), condition: template.condition }).then(canBeChecked, () => false);
    if (mine !== asked.current) return;
    setChosen((was) => ({ ...was, checking: false, plain: !usable }));
    if (!usable) fill(withoutCondition(template));
  };
  const choose = (id: string, track: string): void => {
    asked.current += 1;
    const template = TEMPLATES.find((one) => one.id === id) ?? BLANK;
    const plain = template.changed && !canSet;
    const checking = template.changed && canSet;
    const put = plain ? withoutCondition(template) : template;
    fill(put);
    setChosen({ picked: id, checking, plain, prompt: put.prompt });
    if (checking) void verify(asked.current, template, track);
  };
  return { chosen, choose };
}

export function useTemplates(asked: TemplatesAsked): Templates {
  const { dialogs } = useShell();
  const { chosen, choose } = useChoose(asked);
  const { draft, conditionsOff, offered, focused } = asked;
  const pick = async (): Promise<void> => {
    const choices = [{ id: '', title: 'Blank' }, ...TEMPLATES.map((template) => ({ id: template.id, title: template.name }))];
    const id = await dialogs.pick({ title: 'Start from', choices, initial: chosen.picked });
    if (id !== null) choose(id, String(draft.values.trackId));
  };
  const own = draft.values.prompt !== chosen.prompt;
  const note = chosen.picked ? templateNote({ off: conditionsOff, checking: chosen.checking, plain: chosen.plain, own }) : '';
  const again = (track: string): void => {
    if (chosen.picked) choose(chosen.picked, track);
  };
  return { note, checking: chosen.checking, keys: offered && focused ? [{ key: 'ctrl+p', label: 'template', run: () => void pick() }] : [], again };
}
