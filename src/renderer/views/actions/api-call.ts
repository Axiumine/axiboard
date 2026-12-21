// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A call of a preload method by its name, for the Actions view: its answers are told apart by what they hold (ok, error),
// so a method that is missing, one that throws and one that answers nothing each give `{ error }`.
import { optionalApi } from '../../state/optional-api';

/**
 * What main answers to `name(...args)`; `{ error }` when this version has no such method, when it throws (`failure`
 * says the words of what was thrown) and when it answers nothing.
 */
export async function askMain(name: string, args: readonly unknown[], failure: (thrown: unknown) => string): Promise<unknown> {
  const api = optionalApi();
  const method: unknown = api && Reflect.get(api, name);
  if (typeof method !== 'function') return { error: 'This version of Axiboard cannot do that.' };
  try {
    const answer: unknown = await Reflect.apply(method, undefined, [...args]);
    return answer || { error: 'No answer from Axiboard.' };
  } catch (err) {
    return { error: failure(err) };
  }
}
