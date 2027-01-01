// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// View Issue and Create Pull Request: the desktop opens the browser; a terminal, which may be far from one, shows the
// address as a link and copies it.
import type { ActionDialog } from './action-dialog';

export function linkDialog(title: string, url: string): ActionDialog {
  return {
    title,
    yes: 'Copy Link',
    link: url,
    fields: () => [],
    submit: (_values, acts) => {
      acts.copy(url);
      return Promise.resolve(null);
    },
  };
}
