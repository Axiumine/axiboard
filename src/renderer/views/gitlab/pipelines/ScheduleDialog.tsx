// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialog that makes or changes a pipeline schedule: what it is called, the branch or tag it runs on, the cron
// pattern and its time zone, and whether it is active.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { ConfirmDialog } from '../../actions/run/ConfirmDialog';
import type { PipelinesStore } from './store';
import type { Schedule } from './types';

interface Form {
  description: string;
  ref: string;
  cron: string;
  timezone: string;
  active: boolean;
}

const formOf = (schedule: Schedule | null): Form => (schedule ? { description: schedule.description, ref: schedule.ref.replace(/^refs\/(?:heads|tags)\//, ''), cron: schedule.cron, timezone: schedule.timezone, active: schedule.active } : { description: '', ref: '', cron: '0 3 * * *', timezone: 'UTC', active: true });

function Field({ id, label, value, onChange, hint, mono = false }: Readonly<{ id: string; label: string; value: string; onChange: (text: string) => void; hint?: ReactElement; mono?: boolean }>): ReactElement {
  return (
    <div className="act-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="text" className={`gg-dialog-input${mono ? ' act-mono' : ''}`} spellCheck={false} value={value} onChange={(e) => onChange(e.target.value)} />
      {hint}
    </div>
  );
}

export function ScheduleDialog({ store, schedule }: Readonly<{ store: PipelinesStore; schedule: Schedule | null }>): ReactElement {
  const [form, setForm] = useState(() => formOf(schedule));
  const set = (change: Partial<Form>): void => setForm({ ...form, ...change });
  const submit = async (): Promise<void> => {
    const fields = { description: form.description.trim(), ref: form.ref.trim(), cron: form.cron.trim(), timezone: form.timezone.trim(), active: form.active };
    const answer = await store.edit(schedule ? { kind: 'schedule-edit', scheduleId: schedule.id, ...fields } : { kind: 'schedule-create', ...fields });
    if (!answer.ok) throw new Error(answer.error ?? 'GitLab did not save the schedule.');
    store.openDialog(null);
  };
  return (
    <ConfirmDialog title={schedule ? 'Edit schedule' : 'New schedule'} primaryLabel={schedule ? 'Save schedule' : 'Create schedule'} focusSelector="#gitlab-schedule-description" onSubmit={submit} onCancel={() => store.openDialog(null)}>
      <div className="act-form">
        <Field id="gitlab-schedule-description" label="Description" value={form.description} onChange={(description) => set({ description })} />
        <Field id="gitlab-schedule-ref" label="Branch or tag" value={form.ref} onChange={(ref) => set({ ref })} />
        <Field
          id="gitlab-schedule-cron"
          label="Interval pattern (cron)"
          value={form.cron}
          mono
          onChange={(cron) => set({ cron })}
          hint={
            <div className="act-subtle">
              Minute, hour, day of the month, month, day of the week: <code>0 3 * * *</code> is every day at 03:00.
            </div>
          }
        />
        <Field id="gitlab-schedule-timezone" label="Time zone" value={form.timezone} onChange={(timezone) => set({ timezone })} />
        <label className="act-check">
          <input type="checkbox" checked={form.active} onChange={(e) => set({ active: e.target.checked })} /> Active
        </label>
      </div>
    </ConfirmDialog>
  );
}
