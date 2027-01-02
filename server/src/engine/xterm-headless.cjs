// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The terminal of @xterm/headless. The package is CommonJS built so that Node finds none of its names in an import: this
// file asks for it with require (xterm-headless.d.cts says what it gives).
module.exports = { Terminal: require('@xterm/headless').Terminal };
