// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// escapeHtml and escapeAttr as the Git Graph's views call them: the page's
// (ui/utils.ts's), through page-deps.ts, looked up when called.
import { pageDeps } from './page-deps';

export function escapeHtml(text: unknown): string {
  return pageDeps.escapeHtml(text as string);
}

export function escapeAttr(text: unknown): string {
  return pageDeps.escapeAttr(text);
}
