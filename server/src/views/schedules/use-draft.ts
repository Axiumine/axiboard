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
  readonly change: (values: FormValues, id: string) => void;
  readonly fill: (template: Template) => void;
}

export function useDraft(existing: Schedule | undefined, canTest: boolean): Draft {
  const [state, setState] = useState(() => ({ values: initialValues(existing), timingChanged: false, version: 0 }));
  return {
    ...state,
    change: (values, id) => {
      // A task that is due once should not be lost with the computer's app closed.
      const once = id === 'every' && values.every === 'once' && !existing;
      setState((was) => ({
        ...was,
        values: { ...was.values, ...values, ...(once ? { catchUp: true } : {}) },
        timingChanged: was.timingChanged || TIMING.has(id),
      }));
    },
    fill: (template) => setState((was) => ({ values: templateValues(was.values, template, canTest), timingChanged: true, version: was.version + 1 })),
  };
}
