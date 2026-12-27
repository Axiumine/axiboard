// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const fs = require('node:fs');
const path = require('node:path');

// A Modal is a window of its own. On Android the keyboard does not resize it (the keyboard module sets "adjust nothing" on every one it
// finds), and held sideways a phone's keyboard shows a copy of the field over the whole window. These two rules keep every Modal of
// the app above the keyboard; the way each works is in src/layout/useModalKeyboard.ts and src/components/form.tsx (Field).

const SRC = path.join(__dirname, '..', '..', 'src');

function sources(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(full);
    return entry.name.endsWith('.tsx') ? [full] : [];
  });
}

const modals = sources(SRC)
  .map((file) => ({ file: path.relative(SRC, file), code: fs.readFileSync(file, 'utf8') }))
  .filter(({ code }) => code.includes('<Modal'));

describe('the Modals of the app', () => {
  it('are not left to a bare KeyboardAvoidingView, which does nothing on Android: ModalKeyboard lifts them', () => {
    expect(modals.length).toBeGreaterThan(5);
    expect(modals.filter(({ code }) => code.includes('KeyboardAvoidingView')).map(({ file }) => file)).toEqual([]);
  });

  it('keep the keyboard from taking a field over: a TextInput in a Modal says disableFullscreenUI (Field does)', () => {
    // The tag of each TextInput, up to its closing "/>".
    const tags = (code) =>
      code
        .split('<TextInput')
        .slice(1)
        .map((rest) => rest.slice(0, rest.indexOf('/>')));
    expect(modals.filter(({ code }) => tags(code).some((tag) => !tag.includes('disableFullscreenUI'))).map(({ file }) => file)).toEqual([]);
  });
});
