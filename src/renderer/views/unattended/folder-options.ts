// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of a folder, for a form that says how a session would start there.
import { useEffect, useState } from 'react';

type Options = Record<string, unknown>;

/** The settings sessions start with in `root`; none while they are read, or when they cannot be. */
export function useFolderOptions(root: string): Options {
  const [read, setRead] = useState<{ root: string; options: Options }>({ root, options: {} });
  useEffect(() => {
    // Settings that cannot be read leave the dialog without the line on them.
    window.api.getEffectiveSettings(root).then(
      (options) => setRead({ root, options }),
      () => setRead({ root, options: {} }),
    );
  }, [root]);
  return read.root === root ? read.options : {};
}
