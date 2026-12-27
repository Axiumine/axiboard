// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// engine-split.ts: an item that is larger than one pull request. The intake takes a first part that is useful on its own; with the rule
// `splitWork` the parts it left out go to the todos, where the autopilot finds them marked. A part is never split again, so the work ends.
import { rulesOf } from '../../../shared/src/factory-rules';
import type { FactoryJob } from '../../common/factory/types';
import type { EngineCtx } from './engine-core';
import { guard } from './engine-core';
import { addTodos, foundOf, keepFound } from './engine-todos';

const MAX_PARTS = 5;

/** Adds what the intake left out of a job as todos. What came from an issue is not marked: a person looks at it first. */
async function addParts(ctx: EngineCtx, job: FactoryJob, rest: readonly string[]): Promise<void> {
  const { projectId, item } = job;
  const texts = rest
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter((part) => part !== '')
    .slice(0, MAX_PARTS);
  const { parts } = foundOf(ctx, projectId);
  if (texts.length === 0 || !rulesOf(ctx.deps.store.settings(projectId)).splitWork || !item.provenance.trusted || parts.includes(item.key)) return;
  await guard(ctx, `the parts of ${job.id}`, () => {
    const marked = item.source !== 'issue';
    const keys = addTodos(
      ctx,
      projectId,
      texts.map((part) => `${part} (the rest of: ${item.title})`),
      marked,
    );
    keepFound(ctx, projectId, { parts: [...parts, ...keys] });
    const left = keys.length === 1 ? 'the part left out is' : `the ${keys.length} parts left out are`;
    ctx.deps.notifyProject(projectId, `"${item.title}" is more than one pull request: ${left} in the todos${marked ? '' : ', for you to mark'}.`);
    return Promise.resolve();
  });
}

export { addParts };
