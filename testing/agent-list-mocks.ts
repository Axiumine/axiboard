// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// For the tests of the two lists of the Agents tab: what a click of theirs leads to is a double. Import it first.
import { vi } from 'vitest';

vi.mock('../src/renderer/views/agent-profiles/agents-page', () => ({ openAgentPage: vi.fn(), pickAgent: vi.fn() }));
vi.mock('../src/renderer/app/shell/open-in-app', () => ({ openInApp: vi.fn() }));
vi.mock('../src/renderer/app/shell/open-session', () => ({ launchNewSession: vi.fn() }));
vi.mock('../src/renderer/views/dialogs/session-launch', () => ({ resolveDefaultSessionOptions: vi.fn(() => Promise.resolve({})) }));
