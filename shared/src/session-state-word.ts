// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session's row says it is doing, in one word beside its dot. Both apps say the same.

type RowState = 'attention' | 'working' | 'awaiting' | 'ready' | 'idle' | 'stopped';

const ROW_STATE_WORDS: Readonly<Record<RowState, string>> = { attention: 'Needs you', working: 'Working', awaiting: 'Awaiting', ready: 'Unread', idle: 'Open', stopped: 'Closed' };

export { ROW_STATE_WORDS };
export type { RowState };
