// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Codex's model catalog, as the options form reads it: the names a model can have and the efforts each one takes.
import { isList } from '@axiboard/shared/is-record';
import { fieldsOf } from '../../../../src/common/unknown-values';
import { useLoaded } from '../../ui/hooks';

export interface CodexModel {
  readonly slug: string;
  readonly visible: boolean;
  readonly efforts: readonly string[];
}

const isText = (value: unknown): value is string => typeof value === 'string';

function modelsIn(entry: unknown): CodexModel[] {
  const { slug, visible, efforts } = fieldsOf(entry);
  return isText(slug) ? [{ slug, visible: visible === true, efforts: isList(efforts) ? efforts.filter(isText) : [] }] : [];
}

/** None where the engine has no catalog or cannot read it: every effort stays, and a model is still written. */
export function useCodexModels(): readonly CodexModel[] {
  const loaded = useLoaded('codex-models', async (link) => {
    const answer: unknown = link.has('get-codex-models') ? await link.request('get-codex-models').catch(() => []) : [];
    return isList(answer) ? answer.flatMap(modelsIn) : [];
  });
  return loaded.data ?? [];
}
