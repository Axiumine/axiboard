// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the entries of the menus of a Linux desktop say a program is for
// (src/main/hands/desktop-entries.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const srcPaths = require('../testing/paths');

const { categoriesOfPrograms } = require(srcPaths.file('src/main/hands/desktop-entries'));

function entries(t, files) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'entries-'));
  t.after(() => {
    fs.rmSync(home, { recursive: true, force: true });
  });
  for (const [file, text] of Object.entries(files)) {
    const at = path.join(home, file);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, text);
  }
  return home;
}
const entry = (...lines) => ['[Desktop Entry]', ...lines].join('\n');

test('a program is known by the name of its entry, by the class it says its windows have, and by its file', (t) => {
  const home = entries(t, {
    'a/applications/org.example.Shelly.desktop': entry('Name=Shelly', 'Exec=/usr/bin/shelly-bin --new %U', 'StartupWMClass=shelly-window', 'Categories=GTK;System;TerminalEmulator;'),
    'b/applications/kde/numbers.desktop': entry('Exec="/opt/The Numbers/numbers" %f', 'Categories=Office', '', '[Desktop Action new]', 'Categories=TerminalEmulator'),
  });
  const of = categoriesOfPrograms({ XDG_DATA_HOME: path.join(home, 'a'), XDG_DATA_DIRS: `${path.join(home, 'none')}:${path.join(home, 'b')}` });
  for (const app of ['org.example.Shelly', 'Shelly', 'Shelly-window', 'shelly-bin']) assert.deepEqual(of(app), ['GTK', 'System', 'TerminalEmulator'], app);
  assert.deepEqual(of('Numbers'), ['Office'], 'what comes after the entry itself is of something else');
  assert.deepEqual(of('Firefox'), []);
  assert.deepEqual(of(''), []);
});

test('two entries of one program are both true, but its settings alone do not make it the settings, and one that says nothing is none', (t) => {
  const home = entries(t, {
    'applications/one.desktop': entry('Exec=thing', 'Categories=Utility;'),
    'applications/two.desktop': entry('Exec=thing --settings', 'Categories=Settings;'),
    'applications/panel.desktop': entry('Exec=panel', 'Categories=Settings;Qt;'),
    'applications/panel-network.desktop': entry('Exec=panel network', 'Categories=Settings;'),
    'applications/shell.desktop': entry('Exec=shell', 'Categories=Utility;'),
    'applications/shell-window.desktop': entry('Exec=shell -w', 'Categories=TerminalEmulator;'),
    'applications/three.desktop': entry('Exec='),
    'applications/notes.txt': entry('Exec=thing', 'Categories=IDE;'),
    'applications/odd.desktop/x': '',
  });
  const of = categoriesOfPrograms({ XDG_DATA_HOME: home, XDG_DATA_DIRS: path.join(home, 'none') });
  assert.deepEqual(of('thing'), ['Utility']);
  assert.deepEqual(of('panel').toSorted(), ['Qt', 'Settings', 'Settings']);
  assert.deepEqual(of('shell').toSorted(), ['TerminalEmulator', 'Utility']);
  assert.deepEqual(of('three'), []);
});

test('without the variables of the desktop the usual folders are read', (t) => {
  const home = entries(t, { '.local/share/applications/zeta-numbers.desktop': entry('Categories=Office;'), '.local/share/flatpak/exports/share/applications/org.example.ZetaMail.desktop': entry('Categories=Email;') });
  const of = categoriesOfPrograms({ HOME: home });
  assert.deepEqual([of('zeta-numbers'), of('ZetaMail')], [['Office'], ['Email']]);
  assert.deepEqual(categoriesOfPrograms({})('zeta-numbers'), []);
});

test('the entries are read when they are first asked for, not before: what comes after hands that died has to let go at once', (t) => {
  const home = entries(t, { 'applications/one.desktop': entry('Categories=Office;') });
  const read = t.mock.method(fs, 'readdirSync');
  const of = categoriesOfPrograms({ XDG_DATA_HOME: home, XDG_DATA_DIRS: path.join(home, 'none') });
  assert.equal(read.mock.callCount(), 0);
  assert.deepEqual([of('one'), of('one')], [['Office'], ['Office']]);
  const times = read.mock.callCount();
  of('two');
  assert.equal(read.mock.callCount(), times);
});
