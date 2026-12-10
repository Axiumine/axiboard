// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// Hooks of sessions that outlive an update call this exact path (launched-settings.js). Never move it.
const fs = require('fs'); const path = require('path');
const built = path.join(__dirname, 'out', 'main', 'agent-guard.js');
// The guard's source is .js until it is converted to .ts.
const source = ['agent-guard.ts', 'agent-guard.js'].map((f) => path.join(__dirname, 'src', 'main', f)).find((f) => fs.existsSync(f));
require(process.env.AXIBOARD_GUARD_FROM_SOURCE === '1' && source ? source : built);
