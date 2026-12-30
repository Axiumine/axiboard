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

// Android ends an app whose service is stopped between startForegroundService and startForeground. The app starts it as
// it opens and stops it when the computer refuses the phone, which can come first: a phone taken off the computer's list
// crashed each time it opened.
describe('a stop that comes before the service is up', () => {
  const stop = service.slice(service.indexOf('fun stop('), service.indexOf('fun update('));

  it('waits for the starts on their way', () => {
    expect(stop).toContain('if (starts == 0) context.stopService(');
    expect(native).toContain('KeepAliveService.stop(it)');
    expect(native).not.toContain('stopService(');
    const start = native.slice(native.indexOf('private fun start('));
    expect(start.indexOf('KeepAliveService.expect()')).toBeGreaterThan(-1);
    expect(start.indexOf('KeepAliveService.expect()')).toBeLessThan(start.indexOf('startForegroundService'));
    expect(start.slice(start.indexOf('catch'))).toContain('KeepAliveService.refused()');
  });

  it('is done once the service has come to the foreground, before its task starts', () => {
    const command = service.slice(service.indexOf('override fun onStartCommand('), service.indexOf('override fun onHeadlessJsTaskFinish('));
    const unwanted = command.indexOf('if (!wanted)');
    expect(unwanted).toBeGreaterThan(command.lastIndexOf('startForeground(NOTIFICATION_ID'));
    expect(unwanted).toBeLessThan(command.indexOf('startTask('));
    expect(command.slice(unwanted)).toContain('if (starts == 0) stopSelf()');
  });

  it('is not made by the end of the task, when another start is on its way', () => {
    const finish = service.slice(service.indexOf('override fun onHeadlessJsTaskFinish('), service.indexOf('override fun onDestroy('));
    expect(finish.indexOf('if (starts > 0) return')).toBeGreaterThan(-1);
    expect(finish.indexOf('if (starts > 0) return')).toBeLessThan(finish.indexOf('super.onHeadlessJsTaskFinish('));
  });
});
