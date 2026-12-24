// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which windows keep the user's passwords (src/main/screen/private-apps.ts):
// with one of them on the screen, nothing is looked at.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { isPasswordManager } = require(srcPaths.file('src/main/screen/private-apps'));

const isPrivate = (app, title = '') => isPasswordManager({ app, title });

test('a password manager is known by the name of its program, however a system writes it', () => {
  for (const app of ['1Password', '1password', 'Bitwarden', 'KeePassXC', 'keepassxc', 'KeePass', 'org.keepassxc.KeePassXC', 'Proton Pass', 'proton-pass', 'Enpass',
    'NordPass', 'LastPass', 'Dashlane', 'Keeper Password Manager', 'keeperpasswordmanager', 'Seahorse', 'org.gnome.seahorse.Application', 'kwalletmanager5', 'Passwords', 'Keychain Access']) {
    assert.equal(isPrivate(app), true, app);
  }
});

test('on a Mac one is known by its id too: its name there is in the language of the user', () => {
  const isOne = (app, program, title = '') => isPasswordManager({ app, program, title });
  assert.equal(isOne('Accesso Portachiavi', 'com.apple.keychainaccess'), true);
  assert.equal(isOne('Password', 'com.apple.Passwords'), true);
  assert.equal(isOne('SecurityAgent', 'com.apple.SecurityAgent'), true);
  assert.equal(isOne('Navigatore', 'com.google.Chrome', 'Google Password Manager'), true);
  assert.equal(isOne('Anteprima', 'com.apple.Preview', 'bitwarden.pdf'), false);
});

test('an everyday program is not one, whatever its window says', () => {
  for (const [app, title] of [['Firefox', 'News'], ['Code', 'keepass.ts - App'], ['Slack', 'Passwords and other stories'], ['Goalkeeper', ''], ['Secretstash', ''], ['', '']]) {
    assert.equal(isPrivate(app, title), false, app);
  }
});

test('a password manager open in a browser is one', () => {
  for (const [app, title] of [['firefox', 'Vaults | Bitwarden Web vault — Mozilla Firefox'], ['Google-chrome', '1Password - Google Chrome'], ['Chromium', 'Google Password Manager - Chromium'], ['msedge', 'My vault - LastPass'], ['Brave-browser', 'Proton Pass - Brave']]) {
    assert.equal(isPrivate(app, title), true, title);
  }
  assert.equal(isPrivate('firefox', 'How to pass an exam'), false);
});
