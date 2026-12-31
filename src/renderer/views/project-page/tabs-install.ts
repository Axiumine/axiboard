// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The second half of legacy projects-view.js's page shell: the project's own files, the Plan and Todos tabs,
// the Settings tab and the Move popover are modules their callers import. The two listeners legacy
// projects-view.js registered as it loaded subscribe here, once. (The names those scripts declared, as page globals, are
// the tests': testing/page-names/views/project-page/tabs-install.ts.)
import { closeOnMenu } from '../../ui/context-menu';
import { onProjectNoteChanged, onProjectPlanChanged, onProjectPlanStraggler } from './plan-events';
import { closeProjectPopover } from './move-popover';
import { maybe } from '../../../common/maybe';
import type { Optional } from '../../../common/maybe';

export function installProjectTabs(): void {
  // A menu that opens closes the Move popover (ui/context-menu).
  closeOnMenu(() => closeProjectPopover());
  // A page may have no preload, or an older one that lacks an event.
  const api = maybe<Optional<typeof window.api>>(window.api);
  // A session ticked something, or a file changed on disk; a note was written or emptied.
  api?.onProjectPlanChanged?.(onProjectPlanChanged);
  api?.onProjectNoteChanged?.(onProjectNoteChanged);
  // A session that still writes the plan's old files.
  api?.onProjectPlanStraggler?.(onProjectPlanStraggler);
}
