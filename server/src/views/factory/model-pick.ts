// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// OpenRouter's models for a stage that runs on OpenCode, as the desktop's picker: all of them or the free ones, read
// again on Refresh, with the one the stage has marked. The list filters what is written in it.
import { PICKER_TEXT } from '@axiboard/shared/factory-model-list';
import { pickerView, type PickerView } from '@axiboard/shared/factory-picker-view';
import type { FactoryModels } from '@axiboard/shared/factory-types';
import { accepted } from '../../ui/attempt';
import type { Choice } from '../../ui/contract';
import { messageOf, type Shell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';

type Asked = Pick<Shell, 'link' | 'dialogs'>;

/** The choices that are no model: a model's id is "maker/name". */
const FILTER = ':filter';
const REFRESH = ':refresh';
const NONE = ':none';

async function read({ link, dialogs }: Asked, refresh: boolean): Promise<FactoryModels> {
  dialogs.notice(PICKER_TEXT.loading);
  return accepted(await link.request('factory-models', 'openrouter', { refresh }));
}

function choicesOf(view: PickerView, freeOnly: boolean): Choice[] {
  const models = view.rows.map((row) => {
    const detail = [row.chosen ? PICKER_TEXT.chosen : null, `${row.input} in`, `${row.output} out`, row.context, row.expires, row.reason].filter(Boolean).join(' · ');
    // The names are the provider's.
    return { id: row.id, title: plainText(row.name), detail: plainText(detail), disabled: row.tools === 'no' };
  });
  const none = view.empty === null ? [] : [{ id: NONE, title: view.empty, disabled: true }];
  return [{ id: FILTER, title: freeOnly ? PICKER_TEXT.all : PICKER_TEXT.freeOnly }, { id: REFRESH, title: PICKER_TEXT.refresh }, ...none, ...models];
}

/** Refresh: a read that fails is said, and leaves the list that was there. */
async function readAgain(asked: Asked, was: FactoryModels): Promise<FactoryModels> {
  try {
    return await read(asked, true);
  } catch (error) {
    asked.dialogs.notice(messageOf(error), 'error');
    return was;
  }
}

/** The model picked, or null; `current` is the one the stage has. */
export async function pickModel(asked: Asked, current: string | null): Promise<string | null> {
  let models = await read(asked, false);
  let freeOnly = false;
  for (;;) {
    const view = pickerView(models, { freeOnly, query: '', current });
    const picked = await asked.dialogs.pick({ title: view.copy, choices: choicesOf(view, freeOnly), ...(current === null ? {} : { initial: current }) });
    if (picked === FILTER) {
      freeOnly = !freeOnly;
      // What a free model costs in privacy, said as the desktop does above the free ones.
      if (freeOnly) asked.dialogs.notice(PICKER_TEXT.freeNote);
    } else if (picked === REFRESH) models = await readAgain(asked, models);
    else return picked;
  }
}
