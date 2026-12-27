// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A value of an answer as text, as String() gives it, whatever its type says.
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

const textOf: (value: unknown) => string = String;

export { textOf };
