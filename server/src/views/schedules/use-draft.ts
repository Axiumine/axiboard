// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The form's values as they are being written.
import { useState } from 'react';
import type { Schedule } from '@axiboard/shared/remote/dto';
import type { TemplateFill } from '@axiboard/shared/schedule-templates';
import type { FormValues } from '../../ui/kit';
import { initialValues, templateValues, TIMING } from './draft';

export interface Draft {
  readonly values: FormValues;
  readonly timingChanged: boolean;
  /** Changes when a field the user wrote in was rewritten from outside: the form is drawn anew. */
  readonly version: number;
  /** Something was written or picked: it would be lost by leaving. */
  readonly dirty: boolean;
  readonly change: (values: FormValues, id: string) => void;
  /** Puts a template in the fields left as `before` filled them. */
  readonly fill: (template: TemplateFill, before: TemplateFill) => void;
  /** Writes these fields, as the user would. */
  readonly write: (values: FormValues) => void;
}

interface Held {
  readonly values: FormValues;
  readonly timingChanged: boolean;
  readonly version: number;
  readonly dirty: boolean;
  /** The fields the user wrote in or picked: the form keeps its own copy of them. */
  readonly touched: readonly string[];
}

/**
 * Values written from outside the form, as a template's. The form shows them by itself, and keeps its place, unless they
 * change a field it holds its own copy of.
 */
function written(was: Held, values: FormValues): Held {
  const redraw = was.touched.some((id) => values[id] !== was.values[id]);
  return { ...was, values, version: redraw ? was.version + 1 : was.version, touched: redraw ? [] : was.touched, dirty: true };
}

/** `first` is what a new task starts with where it was opened for something, as an agent's "Schedule". */
export function useDraft(existing: Schedule | undefined, first?: FormValues): Draft {
  const [state, setState] = useState<Held>(() => ({ values: { ...initialValues(existing), ...first }, timingChanged: false, version: 0, dirty: false, touched: [] }));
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
        touched: was.touched.includes(id) ? was.touched : [...was.touched, id],
        dirty: true,
      }));
    },
    fill: (template, before) => setState((was) => ({ ...written(was, templateValues(was.values, template, before)), timingChanged: true })),
    write: (values) => setState((was) => written(was, { ...was.values, ...values })),
  };
}
