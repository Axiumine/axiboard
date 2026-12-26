// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Small values the Git Graph's views make from what they are given: a style's custom property, the address of an issue,
// the element an event is about. A leaf: it imports no module of the view.
import type { CSSProperties } from 'react';
import { fieldsIn } from '../../../common/unknown-values';

/** The custom property a repository's color is given to the sheets by. */
export function repoColorStyle(color: string): CSSProperties & Record<'--repo-color', string> {
  return { '--repo-color': color };
}

/** The Issue URL of a match of the Issue Regex: the template's $1…$8 are the match's groups. */
export function issueUrlOf(template: string, match: RegExpExecArray): string {
  return template.replace(/\$([1-8])/g, (_, n: string) => match[Number(n)] ?? '');
}

/** The closest element matching `selector` from an event's target, itself included; none from what is not an element. */
export function closestFrom(target: EventTarget | null, selector: string): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>(selector) : null;
}

/** The `message` of what was thrown, when it has one to say; else `otherwise`. */
export function saidOr(thrown: unknown, otherwise: string): string {
  return fieldsIn(thrown).message ? String(fieldsIn(thrown).message) : otherwise;
}
