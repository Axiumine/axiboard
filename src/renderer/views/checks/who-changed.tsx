// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "Who changed it" row of a file's menu.
import { openInBody } from '../dialogs/open-in-body';
import { WhoChangedDialog } from './WhoChangedDialog';

export { WHO_CHANGED } from '../../../../shared/src/agents-quality-checks';

export function openWhoChanged(filePath: string): void {
  openInBody((close) => <WhoChangedDialog filePath={filePath} onClose={close} />, { holdsFocus: true });
}
