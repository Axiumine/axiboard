// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a tool is described to a session's CLI: its arguments as a JSON schema,
// with the few keywords the tools use, and what it does to the rest.

/** One property of a tool's input schema (the JSON Schema keywords the tools use). */
export interface ToolProperty {
  type: 'string' | 'integer' | 'boolean' | 'array' | 'object';
  description?: string;
  enum?: string[];
  default?: string | number | boolean;
  pattern?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  items?: ToolProperty;
  /** An object's own properties; it takes no other (additionalProperties: false). */
  properties?: Record<string, ToolProperty>;
  required?: string[];
  additionalProperties?: false;
}

export interface ToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  openWorldHint: boolean;
}

export interface ToolSchema {
  type: 'object';
  properties: Record<string, ToolProperty>;
  required?: string[];
  additionalProperties: false;
}

export interface Tool {
  name: string;
  description: string;
  inputSchema: ToolSchema;
  annotations: ToolAnnotations;
}

type Limits = Pick<ToolProperty, 'pattern' | 'minLength' | 'maxLength'>;

export const text = (description: string, limits: Limits = {}): ToolProperty => ({ type: 'string', description, ...limits });
export const choice = (description: string, values: string[], fallback?: string): ToolProperty => ({
  type: 'string',
  description,
  enum: values,
  ...(fallback ? { default: fallback } : {}),
});
export const wholeNumber = (description: string, minimum: number, maximum: number, fallback: number): ToolProperty => ({
  type: 'integer',
  description,
  minimum,
  maximum,
  default: fallback,
});
export const yesOrNo = (description: string, fallback: boolean): ToolProperty => ({ type: 'boolean', description, default: fallback });
// Older drafts of JSON Schema do not allow an empty `required`.
export const schema = (properties: Record<string, ToolProperty>, required: string[] = []): ToolSchema => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
});

// These say what a tool really does. They are not there to avoid a CLI's questions.
export const READS: ToolAnnotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
/** Changes what Axiboard keeps, in a way that can be undone. */
export const CHANGES: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
export const MAKES_OTHERS_ACT: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, openWorldHint: true };
export const STOPS: ToolAnnotations = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };
