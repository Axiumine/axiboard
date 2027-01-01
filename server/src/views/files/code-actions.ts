// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What can be done about the code, as commands of the editor: its menu, the palette and their keys run them. They are the
// entries of the desktop editor's right-click menu that are about the code, its problems, and what its status bar's
// language server button offers.
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import type { Dialogs, Navigation } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { isRecord } from '../../ui/record';
import type { Commands } from './code-commands';
import { nameAt, saidOf, type UsageHints } from './code-hints';
import type { LanguageServer, ServerStatus } from './code-server';
import type { EditorCommand } from './editor-commands';

interface ActionsOf {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly commands: Commands;
  readonly server: LanguageServer;
  readonly usages: UsageHints;
  /** The text's lines. */
  readonly lines: readonly string[];
  readonly copy: (text: string) => unknown;
  readonly suggest: () => void;
  readonly hover: () => void;
  readonly signature: () => void;
}

const action = (id: string, title: string, run: () => void, ...keys: string[]): EditorCommand => ({ id, title, run, ...(keys.length ? { keys } : {}) });

const capable = ({ server }: ActionsOf, capability: string): boolean => Boolean(server.joined?.client.capabilities()[capability]);

/** Runs what asks the engine, and says why it could not. */
const doing =
  ({ dialogs }: ActionsOf, run: () => Promise<unknown>): (() => void) =>
  () => {
    run().catch((error: unknown) => dialogs.notice(messageOf(error), 'error'));
  };

/** Each thing said of a symbol still declared where the graph says it is, with the place of its name. */
function usedOf({ usages, lines }: ActionsOf) {
  return usages.symbols.flatMap((symbol) => {
    const line = symbol.line - 1;
    const character = nameAt(lines[line] ?? '', symbol.name);
    return character < 0 ? [] : saidOf(symbol).map((said) => ({ ...said, name: symbol.name, line, character }));
  });
}

/** The symbols of the file that others use: one picked shows who. */
async function usedSymbols({ dialogs, commands }: ActionsOf, used: ReturnType<typeof usedOf>): Promise<void> {
  const choices = used.map((one, at) => ({ id: String(at), title: plainText(one.name), detail: `${one.text}  line ${one.line + 1}` }));
  const picked = await dialogs.pick({ title: 'Used symbols of this file', choices });
  const one = picked === null ? undefined : used[Number(picked)];
  if (!one) return;
  commands.jump(one);
  commands.related(one.relation);
}

/** The list of the used symbols, and the "Usages" switch of the desktop editor's menu. */
function usageActions(on: ActionsOf): EditorCommand[] {
  const used = usedOf(on);
  const { on: shown, toggle } = on.usages;
  const title = shown ? 'Usages: off' : 'Usages: on';
  return [
    ...(used.length
      ? [
          action(
            'used-symbols',
            'Used symbols of this file…',
            doing(on, () => usedSymbols(on, used)),
          ),
        ]
      : []),
    ...(shown === undefined ? [] : [action('usage-hints', title, toggle)]),
  ];
}

function symbolActions(on: ActionsOf): EditorCommand[] {
  const { commands } = on;
  return [
    action('definition', 'Go to Definition', commands.definition, 'f12'),
    action('usages', 'Find Usages', () => commands.related('usages'), 'shift+f12'),
    action('implementation', 'Go to Implementation', () => commands.related('implementations'), 'ctrl+f12'),
    ...(on.server.joined ? [action('type-declaration', 'Go to Type Declaration', () => commands.related('type'))] : []),
    action('implements', 'Go to What It Implements', () => commands.related('supers')),
    action('rename', 'Rename Symbol', commands.rename, 'f2'),
    ...usageActions(on),
  ];
}

function textActions(on: ActionsOf): EditorCommand[] {
  const { commands } = on;
  return [
    action('suggest', 'Suggestions', on.suggest, 'ctrl+space', 'alt+.'),
    action('hover', 'Show Hover', on.hover, 'alt+h'),
    ...(capable(on, 'signatureHelpProvider') ? [action('signature', 'Show Signature', on.signature, 'ctrl+shift+space')] : []),
    action('problems', 'Problems…', commands.list),
    action('next-problem', 'Next Problem', () => commands.step(1), 'f8'),
    action('previous-problem', 'Previous Problem', () => commands.step(-1), 'shift+f8'),
    // A terminal sends the letter as it is typed, or as Shift made it.
    action('format', 'Format Document', () => commands.format(false), 'alt+shift+f', 'alt+shift+F'),
    action('format-selection', 'Format Selection', () => commands.format(true)),
  ];
}

/** Restarting the server that runs, or starting one that did not start or stopped. */
function startActions(on: ActionsOf, { sessionId, state }: ServerStatus): EditorCommand[] {
  const { link, dialogs, server } = on;
  if (sessionId) {
    const restart = async (): Promise<void> => {
      const answer = await link.computer('lsp-restart', sessionId);
      if (isRecord(answer) && typeof answer.error === 'string') dialogs.notice(answer.error, 'error');
    };
    return [action('language-server-restart', 'Restart Language Server', doing(on, restart))];
  }
  return state === 'too-many' || state === 'stopped' ? [action('language-server-start', 'Start Language Server', server.retry)] : [];
}

function serverActions(on: ActionsOf): EditorCommand[] {
  const { link, navigation, server, copy } = on;
  if (!server.status) return [];
  const { state, install, projectId } = server.status;
  return [
    ...startActions(on, server.status),
    ...(install && state === 'not-installed' ? [action('language-server-install', 'Copy Install Command', () => copy(install))] : []),
    ...(projectId ? [action('language-servers', 'Project Language Servers…', () => navigation.open('knowledge.language-servers', { projectId }))] : []),
    action(
      'language-servers-off',
      'Turn Language Servers Off',
      doing(on, () => act(link, 'set-language-servers', false)),
    ),
  ];
}

export const codeActions = (on: ActionsOf): EditorCommand[] => [...symbolActions(on), ...textActions(on), ...serverActions(on)];
