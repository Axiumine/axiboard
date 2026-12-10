// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// The SubagentStop hook in the user's Claude settings calls this exact path (claude-hook-settings.js). Never move it.
const fs = require('fs'); const path = require('path');
const built = path.join(__dirname, 'out', 'main', 'btw-hook.js');
const source = path.join(__dirname, 'src', 'main', 'btw-hook.ts');
require(process.env.AXIBOARD_GUARD_FROM_SOURCE === '1' && fs.existsSync(source) ? source : built);
