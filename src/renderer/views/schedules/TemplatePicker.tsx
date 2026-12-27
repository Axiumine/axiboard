// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Start from" in the dialog of a new scheduled task (templates.ts). Choosing replaces only the fields that are
// empty or still as the choice before filled them: never what the user wrote.
import { useEffect, useRef, useState } from 'react';
import type { ReactElement, RefObject } from 'react';
import { present } from '../../../common/present';
import type { Run } from './ScheduleCondition';
import { BLANK, canBeChecked, TEMPLATES, withoutCondition } from './templates';
import type { TemplateFill } from './templates';

/** The fields of the dialog a template fills. */
interface Fields {
  name: RefObject<HTMLInputElement | null>;
  prompt: RefObject<HTMLTextAreaElement | null>;
  time: RefObject<HTMLInputElement | null>;
  minute: RefObject<HTMLInputElement | null>;
  every: RefObject<string>;
  setEvery: (next: string) => void;
}

const conditionOf = (of: Pick<TemplateFill, 'changed' | 'condition'>): string => JSON.stringify([of.changed, of.condition]);

function fillText(ref: RefObject<HTMLInputElement | HTMLTextAreaElement | null>, before: string, next: string): void {
  const field = present(ref.current, 'template field');
  if (!field.value.trim() || field.value === before) field.value = next;
}

/** The time fields go together: one of them changed by hand keeps them all. */
function fillTiming(fields: Fields, before: TemplateFill, next: TemplateFill): void {
  const time = present(fields.time.current, 'time field');
  const minute = present(fields.minute.current, 'minute field');
  if (fields.every.current !== before.every || time.value !== before.time || minute.value !== before.minute) return;
  time.value = next.time;
  minute.value = next.minute;
  fields.setEvery(next.every);
}

/** Whether the prompt in the field is not the chosen template's: then nothing is said of what it asks. */
function useOwnPrompt(prompt: Fields['prompt'], filled: RefObject<TemplateFill>) {
  const [own, setOwn] = useState(false);
  const typed = (): void => {
    setOwn(present(prompt.current, 'prompt field').value !== filled.current.prompt);
  };
  return { own, typed };
}

/** Read after the test check too, when the render that asked for it is gone. */
function useLatest(run: Run): RefObject<Run> {
  const latest = useRef(run);
  latest.current = run;
  return latest;
}

/** What a chosen template puts in the fields and in the condition, where the user has written nothing of their own. */
function useFill(fields: Fields, run: Run) {
  const filled = useRef(BLANK);
  const { own, typed } = useOwnPrompt(fields.prompt, filled);
  const latest = useLatest(run);
  const fill = (next: TemplateFill): void => {
    const before = filled.current;
    filled.current = next;
    fillText(fields.name, before.name, next.name);
    fillText(fields.prompt, before.prompt, next.prompt);
    fillTiming(fields, before, next);
    typed();
    if (conditionOf(latest.current) === conditionOf(before)) latest.current.put(next.changed, next.condition);
  };
  return { own, typed, latest, fill };
}

/** The number of the last check asked: an older one fills nothing. */
function useAsked(): RefObject<number> {
  const asked = useRef(0);
  // A check still out when the dialog closes fills nothing.
  useEffect(
    () => () => {
      asked.current++;
    },
    [],
  );
  return asked;
}

export function useTemplates(offered: boolean, fields: Fields, run: Run, place: () => Record<string, unknown>) {
  const [picked, setPicked] = useState('');
  const [checking, setChecking] = useState(false);
  const [plain, setPlain] = useState(false);
  const { own, typed, latest, fill } = useFill(fields, run);
  const asked = useAsked();

  /** A condition that could not be read here would never start the task. */
  const verify = async (mine: number, template: TemplateFill): Promise<void> => {
    setChecking(true);
    const usable = await window.api.testScheduleCheck({ ...place(), condition: template.condition }).then(canBeChecked, () => false);
    if (mine !== asked.current) return;
    setChecking(false);
    if (usable) return;
    setPlain(true);
    fill(withoutCondition(template));
  };

  const choose = (id: string): void => {
    const mine = ++asked.current;
    const template = TEMPLATES.find((t) => t.id === id) ?? BLANK;
    const off = template.changed && latest.current.off !== false;
    setPicked(id);
    setChecking(false);
    setPlain(off);
    fill(off ? withoutCondition(template) : template);
    if (template.changed && !off) void verify(mine, template);
  };

  return {
    offered: offered && run.templates,
    off: run.off,
    picked,
    checking,
    plain,
    own,
    choose,
    typed,
    /** The task moved to another place: what can be checked there may differ. */
    again(): void {
      if (picked) choose(picked);
    },
  };
}

type Templates = ReturnType<typeof useTemplates>;

/** What is said beside the chosen template. */
function note({ off, checking, plain, own }: Templates): string {
  const asks = own ? 'The prompt is not the template’s as written: check what it asks the agent to do. The session settings below decide what it may do.' : 'It asks the agent to change nothing. This is an instruction, not a block: the session settings below decide what it may do.';
  if (checking) return `${asks} Checking what can be watched here…`;
  if (!plain) return asks;
  const why = off ? 'Conditions are off in Settings › Features' : 'GitHub or GitLab cannot be checked here';
  return `${asks} ${why}, so the template adds no condition.`;
}

/**
 * The dialog's title, with "Start from" beside it where it is offered. No div here: the first
 * one of the dialog is the first field, which the stylesheet rounds (:first-of-type).
 */
export function TemplateHead({ templates, title }: Readonly<{ templates: Templates; title: string }>): ReactElement {
  if (!templates.offered) return <h3>{title}</h3>;
  return (
    <>
      <header className="sd-head">
        <h3 title={title}>{title}</h3>
        <label className="sd-start">
          <span>Start from</span>
          <select
            className="settings-select"
            id="sd-template"
            value={templates.picked}
            onChange={(e) => {
              templates.choose(e.target.value);
            }}
          >
            <option value="">Blank</option>
            {TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      </header>
      {templates.picked && (
        <p className="settings-description sd-template-note" id="sd-template-note" role="status">
          {note(templates)}
        </p>
      )}
    </>
  );
}
