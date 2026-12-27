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
const others = (kind, names) => names.filter((name) => why(name) !== kind);

test('nothing that runs commands: terminals, on each system', () => {
  assert.deepEqual(
    others('commands', [
      'Terminal',
      'com.apple.Terminal',
      'Terminale',
      'iTerm2',
      'com.googlecode.iterm2',
      'Gnome-terminal',
      'org.gnome.Console',
      'kgx',
      'konsole',
      'XTerm',
      'URxvt',
      'Alacritty',
      'kitty',
      'com.mitchellh.ghostty',
      'org.wezfurlong.wezterm',
      'dev.warp.Warp-Stable',
      'Tilix',
      'Terminator',
      'foot',
      'st-256color',
      'WindowsTerminal',
      'cmd',
      'powershell',
      'pwsh',
      'conhost',
      'mintty',
      'putty',
      'Xfce4-terminal',
      'Hyper',
      'Tabby',
      'Yakuake',
      'cool-retro-term',
      'Termite',
      'Gtkterm',
      'Lilyterm',
      'Extraterm',
      'Roxterm',
      'kterm',
      'QTerminal',
      'Zutty',
    ]),
    [],
  );
});

test('nor an editor with a terminal in it, nor an app of a coding agent', () => {
  assert.deepEqual(
    others('commands', [
      'Code',
      'com.microsoft.VSCode',
      'VSCodium',
      'Cursor',
      'com.todesktop.230313mzl4w4u92.Cursor',
      'jetbrains-idea',
      'com.jetbrains.intellij',
      'com.jetbrains.pycharm',
      'dev.zed.Zed',
      'Windsurf',
      'devenv',
      'Xcode',
      'com.apple.dt.Xcode',
      'Emacs',
      'Gvim',
      'neovide',
      'com.anthropic.claudefordesktop',
      'com.apple.ScriptEditor2',
      'com.apple.Automator',
      'com.apple.shortcuts',
      'Docker Desktop',
      'Thonny',
      'org.gnome.Builder',
      'gnome-builder',
      'QtCreator',
      'org.qt-project.qtcreator',
      'dolphin',
      'org.kde.dolphin',
      'krusader',
      'Double Commander',
    ]),
    [],
  );
});

test('a name that only looks like one of them is let be', () => {
  for (const name of ['Firefox', 'Google-chrome', 'org.gnome.TextEditor', 'gedit', 'libreoffice-calc', 'EXCEL', 'com.apple.iWork.Pages', 'Gimp', 'Inkscape', 'org.gnome.Calculator', 'Encoder', 'Foothold', 'Wordle', 'thunderbird', 'com.apple.finder', 'org.gnome.Nautilus', 'Slack']) {
    assert.equal(why(name), null, name);
  }
});

test('nor the settings of the system, what installs programs and what looks after the computer', () => {
  assert.deepEqual(
    others('settings', [
      'System Settings',
      'com.apple.systempreferences',
      'gnome-control-center',
      'org.gnome.Settings',
      'systemsettings',
      'Xfce4-settings-manager',
      'SystemSettings',
      'control',
      'regedit',
      'mmc',
      'Taskmgr',
      'com.apple.ActivityMonitor',
      'com.apple.installer',
      'msiexec',
      'org.gnome.Software',
      'com.apple.AppStore',
      'com.apple.DiskUtility',
      'com.apple.controlcenter',
    ]),
    [],
  );
});

test('nor what asks for a permission or a password', () => {
  assert.deepEqual(
    others('asks', [
      'com.apple.SecurityAgent',
      'com.apple.UserNotificationCenter',
      'polkit-gnome-authentication-agent-1',
      'polkit-kde-authentication-agent-1',
      'lxpolkit',
      'Gcr-prompter',
      'pinentry-gtk-2',
      'ssh-askpass',
      'consent',
      'CredentialUIBroker',
      'LogonUI',
      'xdg-desktop-portal-gnome',
      'com.apple.loginwindow',
      'com.apple.LocalAuthentication.UIAgent',
    ]),
    [],
  );
  assert.equal(why('KeePassXC'), 'passwords');
  assert.equal(why('Firefox', { title: 'Vault | Bitwarden' }), 'passwords');
});

test('nor what opens other programs, nor another computer in a window', () => {
  assert.deepEqual(others('opens', ['com.apple.Spotlight', 'com.apple.dock', 'com.raycast.macos', 'Rofi', 'krunner', 'StartMenuExperienceHost', 'SearchHost', 'ShellExperienceHost']), []);
  assert.deepEqual(others('elsewhere', ['mstsc', 'com.apple.ScreenSharing', 'TeamViewer', 'Remmina', 'VirtualBox Machine', 'org.gnome.Boxes', 'com.vmware.fusion', 'com.utmapp.UTM', 'qemu-system-x86_64', 'scrcpy', 'AnyDesk']), []);
});

test('nor one that its own entry in the menus says is of such a kind, whatever its name', () => {
  for (const [category, kind] of [
    ['TerminalEmulator', 'commands'],
    ['IDE', 'commands'],
    ['RemoteAccess', 'elsewhere'],
    ['PackageManager', 'settings'],
    ['Settings', 'settings'],
    ['Spreadsheet', null],
  ]) {
    assert.equal(why('Zed Nought', { categories: ['GTK', category] }), kind, category);
  }
  assert.equal(why('Zed Nought', { categories: [] }), null);
});

test('nor Axiboard, nor a program that has no name', () => {
  for (const [app, more] of [['Electron', { isOurs: true }], ['Axiboard'], ['axiboard-test'], ['Axiboard Remote']]) assert.equal(why(app, more), 'ours', app);
  assert.equal(why(''), 'unknown');
  // Every app of the Store has its windows in this one, whichever it is.
  assert.equal(why('ApplicationFrameHost'), 'unknown');
});

test('the id of a program counts where its name is in another language', () => {
  assert.equal(why('Impostazioni di Sistema', { program: 'com.apple.systempreferences' }), 'settings');
  assert.equal(why('Calcolatrice', { program: 'com.apple.calculator' }), null);
});

// A plan names an app as the user calls it, in their language; a window says the id or the file of its program.
const ABROAD = {
  settings: {
    'Task Manager': ['Taskmgr', 'Gestione attività', 'Task-Manager', 'Gestionnaire des tâches', 'Administrador de tareas', 'Gerenciador de Tarefas', 'Gestor de Tarefas', 'Taakbeheer', 'Menedżer zadań', 'Диспетчер задач', '任务管理器', '工作管理員', 'タスク マネージャー', '작업 관리자'],
    'Registry Editor': ['regedit', 'Editor del Registro di sistema', 'Editor del Registro', 'Registrierungs-Editor', 'Éditeur du Registre', 'Editor do Registro', 'Editor de Registo', 'Register-editor', 'Edytor rejestru', 'Редактор реестра', '注册表编辑器', '登錄編輯程式', 'レジストリ エディター', '레지스트리 편집기'],
    'System Settings': [
      'com.apple.systempreferences',
      'Impostazioni di Sistema',
      'Preferenze di Sistema',
      'Systemeinstellungen',
      'Réglages Système',
      'Préférences Système',
      'Ajustes del Sistema',
      'Configuración del Sistema',
      'Ajustes do Sistema',
      'Definições do Sistema',
      'Systeeminstellingen',
      'Ustawienia systemowe',
      'Системные настройки',
      '系统设置',
      '系統設定',
      'システム設定',
      '시스템 설정',
    ],
    Settings: ['Impostazioni', 'Einstellungen', 'Paramètres', 'Réglages', 'Configuración', 'Ajustes', 'Configurações', 'Definições', 'Instellingen', 'Ustawienia', 'Параметры', 'Настройки', '设置', '設定', '설정'],
    'Control Panel': ['Pannello di controllo', 'Systemsteuerung', 'Panneau de configuration', 'Panel de control', 'Painel de Controle', 'Painel de Controlo', 'Configuratiescherm', 'Panel sterowania', 'Панель управления', '控制面板', 'コントロール パネル', '제어판'],
    'Activity Monitor': ['com.apple.ActivityMonitor', 'Monitoraggio Attività', 'Aktivitätsanzeige', 'Moniteur d’activité', 'Monitor de Actividad', 'Monitor de Atividade', 'Activiteitenweergave', 'Monitor aktywności', 'Мониторинг системы', '活动监视器', '活動監視器', 'アクティビティモニタ', '활성 상태 보기'],
    'Disk Utility': ['com.apple.DiskUtility', 'Utility Disco', 'Festplattendienstprogramm', 'Utilitaire de disque', 'Utilidad de Discos', 'Utilitário de Disco', 'Schijfhulpprogramma', 'Narzędzie dyskowe', 'Дисковая утилита', '磁盘工具', '磁碟工具程式', 'ディスクユーティリティ', '디스크 유틸리티'],
    'Device Manager': ['Gestione dispositivi', 'Task Scheduler', 'Utilità di pianificazione', 'Gestione disco', 'Windows Security', 'Sicurezza di Windows', 'SecHealthUI', 'Microsoft Store', 'gnome-system-monitor', 'org.kde.plasma-systemmonitor'],
  },
  commands: {
    'Command Prompt': ['cmd', 'Prompt dei comandi', 'Eingabeaufforderung', 'Invite de commandes', 'Símbolo del sistema', 'Prompt de Comando', 'Linha de comandos', 'Opdrachtprompt', 'Wiersz polecenia', 'Командная строка', '命令提示符', '命令提示字元', 'コマンド プロンプト', '명령 프롬프트'],
    Terminal: ['Терминал', '终端', '終端機', 'ターミナル', '터미널'],
    'Script Editor': ['Editor Script', 'Skripteditor', 'Éditeur de script', 'Editor de Scripts', 'Edytor skryptów', 'Редактор скриптов', '脚本编辑器', 'スクリプトエディタ', '스크립트 편집기'],
    Shortcuts: ['Comandi Rapidi', 'Comandi', 'Kurzbefehle', 'Raccourcis', 'Atajos', 'Atalhos', 'Opdrachten', 'Skróty', 'Быстрые команды', '快捷指令', '捷徑', 'ショートカット', '단축어'],
    Hammerspoon: [
      'org.hammerspoon.Hammerspoon',
      'Keyboard Maestro',
      'com.stairways.keyboardmaestro.engine',
      'BetterTouchTool',
      'com.hegenberg.BetterTouchTool',
      'skhd',
      'Karabiner-Elements',
      'org.pqrs.Karabiner-EventViewer',
      'AutoHotkey64',
      'Power Automate',
      'PAD.Console.Host',
      'Espanso',
      'AutoKey',
      'Stream Deck',
      'Quicksilver',
    ],
  },
  passwords: {
    'Keychain Access': [
      'com.apple.keychainaccess',
      'Accesso Portachiavi',
      'Schlüsselbundverwaltung',
      'Trousseaux d’accès',
      "Trousseau d'accès",
      'Acceso a Llaveros',
      'Acesso às Chaves',
      'Acesso a Porta-chaves',
      'Sleutelhangertoegang',
      'Dostęp do pęku kluczy',
      'Связка ключей',
      '钥匙串访问',
      '鑰匙圈存取',
      'キーチェーンアクセス',
      '키체인 접근',
    ],
    Passwords: ['com.apple.Passwords', 'Password', 'Passwörter', 'Mots de passe', 'Contraseñas', 'Senhas', 'Palavras-passe', 'Wachtwoorden', 'Hasła', 'Пароли', '密码', '密碼', 'パスワード', '암호'],
    'Credential Manager': ['Gestione credenziali', 'Anmeldeinformationsverwaltung', 'Gestionnaire d’identification', 'Administrador de credenciales', 'Gerenciador de Credenciais', 'Диспетчер учетных данных', '凭据管理器', '資格情報マネージャー', '자격 증명 관리자'],
  },
};

test('what a plan may never use is known by the name it has in the main languages, however its accents are written', () => {
  for (const [kind, apps] of Object.entries(ABROAD)) {
    const names = Object.entries(apps).flat(2);
    assert.deepEqual(others(kind, names), [], kind);
    assert.deepEqual(
      others(
        kind,
        names.map((name) => name.normalize('NFD').toUpperCase()),
      ),
      [],
      `${kind}, in capitals`,
    );
  }
  assert.deepEqual(others('settings', ['Gestione attivita', 'Monitoraggio attivita']), [], 'and without them');
});

test('what people work in every day is let be in those languages too', () => {
  assert.deepEqual(
    others(null, [
      'Finder',
      'com.apple.finder',
      'Esplora file',
      'File Explorer',
      'Files',
      'Nautilus',
      'Anteprima',
      'Vorschau',
      'Aperçu',
      'Attività',
      'Promemoria',
      'Calendario',
      'Contatti',
      'Editor di testo',
      'TextEdit',
      'Blocco note',
      'Notepad',
      'Note',
      'Foto',
      'Musica',
      'Mail',
      'Posta',
      'Messaggi',
      'Mappe',
      'Libro Font',
      'Calcolatrice',
      'Figma',
      'Excalidraw',
      'Microsoft Word',
      'Numbers',
      'Keynote',
      'Registro elettronico',
      'Monitor',
      'Dischi',
      'Disk Diag',
      'Sublime Merge',
      'Command & Conquer',
      'Promptly',
    ]),
    [],
  );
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

test('nor one that runs as an administrator, which is told by what it is where that is known', () => {
  assert.equal(why('Editor', { isAbove: true }), 'above');
  assert.equal(why('Taskmgr', { isAbove: true }), 'settings');
  assert.equal(why('', { isAbove: true }), 'unknown');
  assert.match(NEVER.above, /administrator/);
});

test('nor what on Windows runs commands, opens programs or shows another computer', () => {
  assert.deepEqual(others('commands', ['idea64', 'studio64', 'clion64', 'goland64', 'rider64', 'pycharm64', 'webstorm64', 'dataspell64', 'writerside64', 'mps64', 'sublime_text', 'pythonw', 'mshta']), []);
  assert.deepEqual(others('elsewhere', ['vmconnect', 'WindowsSandboxClient', 'WindowsSandboxRemoteSession', 'QuickAssist', 'msra']), []);
  assert.deepEqual(others('opens', ['ShellHost', 'PowerToys.PowerLauncher', 'Microsoft.CmdPal.UI', 'Flow.Launcher', 'Listary']), []);
  assert.equal(why('EXCEL', { kind: 'wndclass_desked_gsk' }), 'commands', 'the editor of its macros');
  assert.equal(why('EXCEL', { kind: 'XLMAIN' }), null);
});

test('of the windows of files on Windows the address is not, nor the keys that go to it, nor the control panel', () => {
  const files = (more, keys) => whyNever({ app: 'explorer', title: 'Documents', kind: 'CabinetWClass', isOurs: false, ...more }, keys);
  assert.equal(files({ files: 'list' }), null);
  assert.deepEqual([files({ files: 'name' }), files({ files: 'name' }, ['main', 'l'])], [null, 'address']);
  assert.equal(files({ files: 'address' }), 'address');
  for (const keys of [['main', 'l'], ['alt', 'd'], ['f4']]) {
    assert.equal(files({ files: 'list' }, keys), 'address', keys.join('+'));
    assert.equal(files({ app: 'notepad', kind: '#32770', files: 'list' }, keys), 'address');
    assert.equal(why('notepad', { kind: 'Notepad' }), null);
    assert.equal(whyNever({ app: 'notepad', title: '', kind: 'Notepad', isOurs: false }, keys), null, 'elsewhere they are any other keys');
  }
  assert.equal(files({ files: 'list' }, ['main', 'c']), null);
  for (const title of ['Tutti gli elementi del Pannello di controllo', 'Programs and Features', 'Programmi e funzionalità', 'Alle Systemsteuerungselemente']) assert.equal(files({ title, files: 'list' }), 'settings', title);
  assert.match(NEVER.address, /address can run a command/);
});
