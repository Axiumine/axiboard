// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The form's values as they are being written.
import { useState } from 'react';
import type { Schedule } from '@axiboard/shared/remote/dto';
import type { Template } from '@axiboard/shared/schedule-templates';
import type { FormValues } from '../../ui/kit';
import { initialValues, templateValues, TIMING } from './draft';

export interface Draft {
  readonly values: FormValues;
  readonly timingChanged: boolean;
  /** Changes when a template rewrote the fields: the form is drawn anew. */
  readonly version: number;
  /** Something was written or picked: it would be lost by leaving. */
  readonly dirty: boolean;
  readonly change: (values: FormValues, id: string) => void;
  readonly fill: (template: Template) => void;
}

export function useDraft(existing: Schedule | undefined, canTest: boolean): Draft {
  const [state, setState] = useState(() => ({ values: initialValues(existing), timingChanged: false, version: 0, dirty: false }));
  return {
    ...state,
    change: (values, id) => {
      // The form gives every field each time: only the one changed is kept, so that what is read later, such as the
      // session settings of another folder, still shows.
      const typed = Object.fromEntries(Object.entries(values).filter(([field]) => field === id));
      // A task that is due once should not be lost with the computer's app closed.
      const once = id === 'every' && values.every === 'once' && !existing;
      setState((was) => ({
        ...was,
        values: { ...was.values, ...typed, ...(once ? { catchUp: true } : {}) },
        timingChanged: was.timingChanged || TIMING.has(id),
        dirty: true,
      }));
    },
    fill: (template) => setState((was) => ({ values: templateValues(was.values, template, canTest), timingChanged: true, version: was.version + 1, dirty: true })),
  };
}
