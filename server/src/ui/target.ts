// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The ids a view was opened with. A view's scope says which of them it has: the fallback is for the types, and is here
// once instead of in every view.
import type { ViewTarget } from './contract';

export const projectOf = (target: ViewTarget): string => target.projectId ?? '';

export const sessionOf = (target: ViewTarget): string => target.sessionId ?? '';

export const folderOf = (target: ViewTarget): string => target.folder ?? '';
