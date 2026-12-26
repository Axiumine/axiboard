// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an event's target is, looked at by its nodeType: the detached sidebar's window has classes of its own, so
// instanceof would not know its nodes.

// A synthetic event's target or relatedTarget is undefined where the browser gives none (a drag the page made up).
function isNode(target: EventTarget | null | undefined): target is Node {
  return target != null && 'nodeType' in target;
}

function hasClosest(target: EventTarget | null | undefined): target is Element {
  return target != null && 'closest' in target;
}

/** `target` when it is a node, else null. */
function nodeOf(target: EventTarget | null | undefined): Node | null {
  return isNode(target) ? target : null;
}

/** `target` when it is an element (it can look for an ancestor), else null. */
function elementOf(target: EventTarget | null | undefined): Element | null {
  return hasClosest(target) ? target : null;
}

// By its tag, not instanceof: a field of another window's document has other classes.
const isInput = (el: Element): el is HTMLInputElement => el.tagName === 'INPUT';

const canBlur = (el: Element): el is Element & { blur(): void } => 'blur' in el && typeof el.blur === 'function';

// By what it has, not instanceof, as above.
const isFocusable = (el: Element): el is HTMLElement => 'focus' in el;

/** Takes the focus off what has it in this document. */
function blurActive(): void {
  const active = document.activeElement;
  if (active && canBlur(active)) active.blur();
}

export { nodeOf, elementOf, isInput, isFocusable, blurActive };
