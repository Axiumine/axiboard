// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The light checks of a settings patch's values.

import { isList } from '../common/unknown-values';
import type { Dict, Validator } from './git-graph-types';

export const isBoolean: Validator = (v) => typeof v === 'boolean';
export const isBooleanOrNull: Validator = (v) => v === null || typeof v === 'boolean';
export const isFiniteNumber: Validator = (v) => typeof v === 'number' && Number.isFinite(v);
export const isFiniteNumberOrNull: Validator = (v) => v === null || isFiniteNumber(v);
export const isNonEmptyString: Validator = (v) => typeof v === 'string';
export const isStringOrNull: Validator = (v) => v === null || typeof v === 'string';
export const isPlainObject = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v);
export const isArrayOfStrings: Validator = (v) => isList(v) && v.every((item) => typeof item === 'string');
export const isEnumOf =
  (...values: string[]): Validator =>
  (v) =>
    values.some((known) => known === v);

/** {name: string, templateUrl: string}[] — git-graph.customPullRequestProviders. */
export const isCustomPullRequestProviderList: Validator = (v) => isList(v) && v.every((entry) => isPlainObject(entry) && typeof entry.name === 'string' && typeof entry.templateUrl === 'string');
