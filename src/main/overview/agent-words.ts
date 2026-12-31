// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words of the agents in what a source answers, taken away for a device the user keeps them off: this computer and the
// phones have a switch each ("Agent's Words in…" in the settings).
import { fieldsOf, isList } from '../../common/unknown-values';

type Strip = (value: unknown) => unknown;

/** What one waits for, without its words: a question has no text, and a permission is answered where it is asked. */
function withoutItsWords(item: unknown): unknown {
  const fields = fieldsOf(item);
  if (fields['kind'] === 'question') return { ...fields, text: null };
  return fields['kind'] === 'permission' ? Object.fromEntries(Object.entries(fields).filter(([name]) => name !== 'call')) : item;
}

const withoutQuestions: Strip = (value) => {
  const { items } = fieldsOf(value);
  return isList(items) ? { ...fieldsOf(value), items: items.map(withoutItsWords) } : value;
};

const withoutMessages: Strip = (value) => {
  const { unread } = fieldsOf(value);
  return isList(unread) ? { ...fieldsOf(value), unread: unread.map((item) => ({ ...fieldsOf(item), said: null })) } : value;
};

/** By source: on this computer a question comes without them already (open-questions.ts). */
const STRIPS: Readonly<Record<'computer' | 'phone', ReadonlyMap<string, Strip>>> = {
  computer: new Map([['marks', withoutMessages]]),
  phone: new Map([
    ['marks', withoutMessages],
    ['waiting', withoutQuestions],
  ]),
};

/** The answer of a source without them, the last value of one that failed too; as it is when it can hold none. */
export function withoutWords(device: 'computer' | 'phone', source: string, answer: unknown): unknown {
  const strip = STRIPS[device].get(source);
  if (!strip) return answer;
  const { value, last, ...rest } = fieldsOf(answer);
  return { ...rest, ...(value ? { value: strip(value) } : {}), ...(last ? { last: { ...fieldsOf(last), value: strip(fieldsOf(last)['value']) } } : {}) };
}
