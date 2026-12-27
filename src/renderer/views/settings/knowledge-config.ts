// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// codebase-memory-mcp's settings, as read, put into the controls of Settings ›
// Node Knowledge (sections.tsx).

/** One of CBM's settings into its control. */
function knShowValue(input: HTMLInputElement, values: Record<string, string>): void {
  input.onblur = null;
  const key = String(input.dataset.knKey);
  if (input.type === 'checkbox') input.checked = values[key] === 'true';
  else if (key === 'ui_port') input.value = values[key] || '9749';
  else input.value = values[key] ?? '';
}

/**
 * Put CBM's settings as read (`values`) into the section's controls, all but a
 * field being typed in (`focused`), which keeps what is typed until it is left.
 * A switch or a choice follows even with the focus: it is not being typed in.
 */
export function knShowConfigValues(el: Pick<Element, 'querySelectorAll'>, values: Record<string, string>, focused: Element | null): void {
  el.querySelectorAll<HTMLInputElement>('[data-kn-key]').forEach((input) => {
    if (input === focused && input.type === 'text') input.onblur = () => knShowValue(input, values);
    else knShowValue(input, values);
  });
}
