// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/** A value that may be null: a field written `name?: Maybe<T>` may also be left out or undefined (the lint rule on a literal `| undefined` would flag every one). */
type Maybe<T> = T | null;

export type { Maybe };
