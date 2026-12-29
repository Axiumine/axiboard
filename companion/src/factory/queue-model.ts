// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One copy for the phone and for the terminal: shared/src/factory-queue-rows.ts.

import { keysToRun, queueBody, type QueueBody, type WorkLists } from '@axiboard/shared/factory-queue-rows';
import type { Loaded } from '@axiboard/shared/factory-queue-lists';
import type { FactorySource } from '@axiboard/shared/factory-types';
import type { FactoryStateDto, FactoryWorkItemDto } from '@axiboard/shared/remote/dto-factory';

export * from '@axiboard/shared/factory-queue-rows';

type Jobs = FactoryStateDto['jobs'];

export const bodyOf = (source: FactorySource, loaded: Loaded<FactoryWorkItemDto> | undefined, filter: string, picked: ReadonlySet<string>, jobs: Jobs): QueueBody => queueBody(source, loaded, { filter, picked, jobs });

export const runKeys = (lists: WorkLists, picked: ReadonlySet<string>, order: readonly string[], jobs: Jobs, one: boolean): string[] => keysToRun(lists, { picked, order, jobs, one });
