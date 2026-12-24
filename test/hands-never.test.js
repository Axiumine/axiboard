// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// Which programs no mouse and no key of Axiboard's ever touches, whatever plan the user approved.
const test = require('node:test');
const assert = require('node:assert/strict');
const { file } = require('../testing/paths');
const { whyNever, NEVER } = require(file('src/main/hands/never'));

const why = (app, more = {}) => whyNever({ app, title: '', isOurs: false, ...more });
/** Those of the names that are not of this kind. */
const others = (kind, names) => names.filter(name => why(name) !== kind);

test('nothing that runs commands: terminals, on each system', () => {
  assert.deepEqual(others('commands', [
    'Terminal', 'com.apple.Terminal', 'Terminale', 'iTerm2', 'com.googlecode.iterm2', 'Gnome-terminal', 'org.gnome.Console', 'kgx', 'konsole', 'XTerm', 'URxvt', 'Alacritty', 'kitty',
    'com.mitchellh.ghostty', 'org.wezfurlong.wezterm', 'dev.warp.Warp-Stable', 'Tilix', 'Terminator', 'foot', 'st-256color', 'WindowsTerminal', 'cmd', 'powershell', 'pwsh', 'conhost',
    'mintty', 'putty', 'Xfce4-terminal', 'Hyper', 'Tabby', 'Yakuake', 'cool-retro-term',
  ]), []);
});

test('nor an editor with a terminal in it, nor an app of a coding agent', () => {
  assert.deepEqual(others('commands', [
    'Code', 'com.microsoft.VSCode', 'VSCodium', 'Cursor', 'com.todesktop.230313mzl4w4u92.Cursor', 'jetbrains-idea', 'com.jetbrains.intellij', 'com.jetbrains.pycharm', 'dev.zed.Zed', 'Windsurf',
    'devenv', 'Xcode', 'com.apple.dt.Xcode', 'Emacs', 'Gvim', 'neovide', 'com.anthropic.claudefordesktop', 'com.apple.ScriptEditor2', 'com.apple.Automator', 'com.apple.shortcuts', 'Docker Desktop',
  ]), []);
});

test('a name that only looks like one of them is let be', () => {
  for (const name of ['Firefox', 'Google-chrome', 'org.gnome.TextEditor', 'gedit', 'libreoffice-calc', 'EXCEL', 'com.apple.iWork.Pages', 'Gimp', 'Inkscape', 'org.gnome.Calculator', 'Encoder', 'Foothold', 'Wordle', 'thunderbird', 'com.apple.finder', 'org.gnome.Nautilus', 'Slack']) {
    assert.equal(why(name), null, name);
  }
});

test('nor the settings of the system, what installs programs and what looks after the computer', () => {
  assert.deepEqual(others('settings', [
    'System Settings', 'com.apple.systempreferences', 'gnome-control-center', 'org.gnome.Settings', 'systemsettings', 'Xfce4-settings-manager', 'SystemSettings', 'control', 'regedit', 'mmc', 'Taskmgr',
    'com.apple.ActivityMonitor', 'com.apple.installer', 'msiexec', 'org.gnome.Software', 'com.apple.AppStore', 'com.apple.DiskUtility', 'com.apple.controlcenter',
  ]), []);
});

test('nor what asks for a permission or a password', () => {
  assert.deepEqual(others('asks', [
    'com.apple.SecurityAgent', 'com.apple.UserNotificationCenter', 'polkit-gnome-authentication-agent-1', 'polkit-kde-authentication-agent-1', 'lxpolkit', 'Gcr-prompter', 'pinentry-gtk-2', 'ssh-askpass',
    'consent', 'CredentialUIBroker', 'LogonUI', 'xdg-desktop-portal-gnome', 'com.apple.loginwindow', 'com.apple.LocalAuthentication.UIAgent',
  ]), []);
  assert.equal(why('KeePassXC'), 'passwords');
  assert.equal(why('Firefox', { title: 'Vault | Bitwarden' }), 'passwords');
});

test('nor what opens other programs, nor another computer in a window', () => {
  assert.deepEqual(others('opens', ['com.apple.Spotlight', 'com.apple.dock', 'com.raycast.macos', 'Rofi', 'krunner', 'StartMenuExperienceHost', 'SearchHost', 'ShellExperienceHost']), []);
  assert.deepEqual(others('elsewhere', ['mstsc', 'com.apple.ScreenSharing', 'TeamViewer', 'Remmina', 'VirtualBox Machine', 'org.gnome.Boxes', 'com.vmware.fusion', 'com.utmapp.UTM', 'qemu-system-x86_64', 'scrcpy', 'AnyDesk']), []);
});

test('nor Axiboard, nor a program that has no name', () => {
  assert.equal(why('Axiboard', { isOurs: true }), 'ours');
  assert.equal(why(''), 'unknown');
  // Every app of the Store has its windows in this one, whichever it is.
  assert.equal(why('ApplicationFrameHost'), 'unknown');
});

test('the id of a program counts where its name is in another language', () => {
  assert.equal(why('Impostazioni di Sistema', { program: 'com.apple.systempreferences' }), 'settings');
  assert.equal(why('Calcolatrice', { program: 'com.apple.calculator' }), null);
});

test('the tools for developers of a browser run commands too', () => {
  for (const title of ['DevTools - example.com', 'Developer Tools — example.com']) assert.equal(why('Google-chrome', { title }), 'commands', title);
  assert.equal(why('Google-chrome', { title: 'A page about DevTools' }), null);
});

test('on Windows the kind of a window tells more than the name of its program', () => {
  assert.equal(why('python', { kind: 'ConsoleWindowClass' }), 'commands');
  assert.equal(why('explorer', { kind: 'CabinetWClass' }), null);
  for (const kind of ['Shell_TrayWnd', 'Progman', '#32770']) assert.equal(why('explorer', { kind }), 'opens', kind);
  assert.equal(why('notepad', { kind: '#32770' }), null);
});

test('each has its words for the user', () => {
  for (const words of Object.values(NEVER)) assert.match(words, /^[A-Z].*\.$/);
});
