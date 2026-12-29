/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const fs = require('fs');
const path = require('path');

// The service starts some time after it is asked to. An update that comes in between, as "Connected to …" does on a fast
// network, must be what its notification shows: it kept the words of the start, and said "Connecting to …" for good.

const source = (name) => fs.readFileSync(path.join(__dirname, '../android/src/main/java/expo/modules/axiboardkeepalive', name), 'utf8');
const service = source('KeepAliveService.kt');
const native = source('AxiboardKeepAliveModule.kt');

describe('the permanent notification', () => {
  it('keeps the words of an update that comes before the service is up', () => {
    const update = service.slice(service.indexOf('fun update('), service.indexOf('private fun manager('));
    expect(update.indexOf('latest = words')).toBeGreaterThan(-1);
    expect(update.indexOf('latest = words')).toBeLessThan(update.indexOf('if (running)'));
  });

  it('shows the words asked for last when the service starts, not those of its intent', () => {
    expect(service).toContain('notification(this, latest)');
    expect(service).not.toContain('getStringExtra');
    const start = native.slice(native.indexOf('private fun start('));
    expect(start.indexOf('KeepAliveService.update(context, text)')).toBeGreaterThan(-1);
    expect(start.indexOf('KeepAliveService.update(context, text)')).toBeLessThan(start.indexOf('startForegroundService'));
  });
});
