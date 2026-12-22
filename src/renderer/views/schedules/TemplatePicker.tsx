// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Start from" in the dialog of a new scheduled task (templates.ts). Choosing replaces only the fields that are
// empty or still as the choice before filled them: never what the user wrote.
import { useEffect, useRef, useState } from 'react';
import type { ReactElement, ReactNode, RefObject } from 'react';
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

export function useTemplates(offered: boolean, fields: Fields, run: Run, place: () => Record<string, unknown>) {
  const [picked, setPicked] = useState('');
  const [checking, setChecking] = useState(false);
  const [plain, setPlain] = useState(false);
  const filled = useRef(BLANK);
  const asked = useRef(0);
  // Read after the test check too, when the render that asked for it is gone.
  const latest = useRef(run);
  latest.current = run;
  // A check still out when the dialog closes fills nothing.
  useEffect(() => () => { asked.current++; }, []);

  const fill = (next: TemplateFill): void => {
    const before = filled.current;
    filled.current = next;
    fillText(fields.name, before.name, next.name);
    fillText(fields.prompt, before.prompt, next.prompt);
    fillTiming(fields, before, next);
    if (conditionOf(latest.current) === conditionOf(before)) latest.current.put(next.changed, next.condition);
  };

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
    const template = TEMPLATES.find(t => t.id === id) ?? BLANK;
    const off = template.changed && latest.current.off !== false;
    setPicked(id);
    setChecking(false);
    setPlain(off);
    fill(off ? withoutCondition(template) : template);
    if (template.changed && !off) void verify(mine, template);
  };

  return {
    offered: offered && run.templates, off: run.off, picked, checking, plain, choose,
    /** The task moved to another place: what can be checked there may differ. */
    again(): void { if (picked) choose(picked); },
  };
}

type Templates = ReturnType<typeof useTemplates>;

/** What is said beside the chosen template. */
function note({ off, checking, plain }: Templates): string {
  const asks = 'It asks the agent to change nothing. This is an instruction, not a block: the session settings below decide what it may do.';
  if (checking) return `${asks} Checking what can be watched here…`;
  if (!plain) return asks;
  const why = off ? 'Conditions are off in Settings › Features' : 'GitHub or GitLab cannot be checked here';
  return `${asks} ${why}, so the template sets no condition and starts once a day.`;
}

/** The dialog's title, with "Start from" beside it where it is offered. */
export function TemplateHead({ templates, children }: Readonly<{ templates: Templates; children: ReactNode }>): ReactElement {
  const title = <h3>{children}</h3>;
  if (!templates.offered) return title;
  return (
    <>
      <div className="sd-head">
        {title}
        <label className="sd-start">
          <span>Start from</span>
          <select className="settings-select" id="sd-template" value={templates.picked} onChange={e => { templates.choose(e.target.value); }}>
            <option value="">Blank</option>
            {TEMPLATES.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
      </div>
      {templates.picked && <div className="settings-description sd-template-note" id="sd-template-note" role="status">{note(templates)}</div>}
    </>
  );
}
