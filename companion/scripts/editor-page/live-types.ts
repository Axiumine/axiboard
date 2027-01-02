// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app passes on to the page of what the computer answers (shared remote/dto-code.ts, where each is explained).

interface Spot {
  line: number;
  character: number;
}
export interface UsageCount {
  name: string;
  line: number;
  users: number;
  implementers: number;
}
/** The characters that ask by themselves; without a list, the server is not asked. */
export interface Able {
  completion?: string[];
  signature?: string[];
}
export interface Problem {
  start: Spot;
  end: Spot;
  severity: 'error' | 'warning' | 'info' | 'hint';
  message: string;
  source?: string;
}
export interface TextEdit {
  start: Spot;
  end: Spot;
  text: string;
}
export interface Suggestion {
  label: string;
  text?: string;
  kind?: string;
  detail?: string;
  isSnippet?: boolean;
  also?: TextEdit[];
}
export interface Suggestions {
  from: number;
  items: Suggestion[];
}
export interface Signature {
  label: string;
  active?: [number, number];
  about?: string;
  others: number;
}
