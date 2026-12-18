// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Readers for what GitHub's GraphQL answers: every field may be missing or null, so each reader gives its type's
// empty value instead, and a view's shape is made without a check at every field.

export type Node = Record<string, unknown>;

export const str = (value: unknown): string => (typeof value === 'string' ? value : '');
export const num = (value: unknown): number => (typeof value === 'number' ? value : 0);
export const bool = (value: unknown): boolean => value === true;
/** A string that says something, else null. */
export const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/** The value at a path of keys, or undefined where the path breaks. */
export function dig(value: unknown, ...path: string[]): unknown {
  let current = value;
  for (const key of path) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as Node)[key];
  }
  return current;
}

/** The objects of a list, without the nulls GitHub leaves for what it cannot show. */
export function rows(list: unknown): Node[] {
  return Array.isArray(list) ? list.filter((item): item is Node => typeof item === 'object' && item !== null) : [];
}

/** The nodes of a connection. */
export const nodes = (connection: unknown): Node[] => rows(dig(connection, 'nodes'));

/** A label's colour is GitHub's six hex digits; anything else is left out, as it goes into a style. */
export const colorOf = (value: unknown): string => (/^[0-9a-f]{6}$/i.test(str(value)) ? str(value) : '');

/** A label as the views draw it. */
export const labelOf = (node: Node) => ({ id: str(node.id), name: str(node.name), color: colorOf(node.color), description: str(node.description) });

/** A person as the views draw them. */
export const personOf = (node: Node) => ({ id: str(node.id), login: str(node.login), name: str(node.name), avatar: text(node.avatarUrl) });
