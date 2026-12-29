// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { agentEntry, resultEntry, userEntry, type Entry } from '../sample/conversations';
import type { Answers, DemoContext } from '../types';
import type { DemoWorld } from '../world';

// The terminals of the demo, and what answers what is typed in them or sent from the chat: a canned reply.

export const REPLY = 'This is the **demo**: no computer is connected, so nothing ran. Paired with Axiboard on your own computer, your agent would answer here.';
const COMMAND_REPLY = 'demo: no computer is connected, so this command did not run.';
export const REPLY_AFTER_MS = 1400;

const ESC = String.fromCharCode(27);
/** What a terminal sends around a paste, and for its arrows and the mouse: not text. */
const SEQUENCES = new RegExp(`${ESC}\\[[<?]?[0-9;]*[ -/]*[@-~]`, 'g');

const green = (text: string) => `${ESC}[32m${text}${ESC}[0m`;
const dim = (text: string) => `${ESC}[2m${text}${ESC}[0m`;

/** `text` in lines no wider than the terminal, cut between words. */
function wrap(text: string, cols: number): string[] {
  return text.split('\n').flatMap((paragraph) => {
    const lines = [''];
    for (const word of paragraph.split(' ')) {
      const last = lines.at(-1)!;
      if (last && last.length + word.length + 1 > cols) lines.push(word);
      else lines[lines.length - 1] = last ? `${last} ${word}` : word;
    }
    return lines;
  });
}

const reply = (text: string, cols: number) => wrap(text.replaceAll('**', '').replaceAll('`', ''), cols - 2).map((line, index) => `${index ? ' ' : green('●')} ${line}`);

/** One entry of a conversation, as lines of the terminal. */
function linesOf({ message }: Entry, cols: number): string[] {
  if (typeof message.content === 'string') return ['', ...wrap(message.content, cols - 2).map((line) => dim(`> ${line}`)), ''];
  const [block] = message.content as any[];
  if (block.type === 'tool_use')
    return [
      `${green('●')} ${block.name}(${String(block.input.file_path ?? block.input.command ?? block.input.pattern ?? '…')
        .split('/')
        .at(-1)})`,
    ];
  if (block.type === 'tool_result')
    return [
      dim(
        `  ⎿ ${String(block.content)
          .split('\n')[0]
          .slice(0, cols - 6)}`,
      ),
    ];
  return block.text ? reply(block.text, cols) : [];
}

const isShell = (world: DemoWorld, id: string) => world.sessions.find((s) => s.sessionId === id)?.type === 'terminal';

/** What a session's terminal shows before anything is typed. */
function opening(world: DemoWorld, id: string): string {
  if (isShell(world, id)) return ['$ npm run dev', '', `  ${green('ready')}  the site is served on this computer`, '', '$ '].join('\r\n');
  const said = (world.transcripts[id] ?? []).flatMap((entry) => linesOf(entry, world.size.cols));
  return [...said, '', '> '].join('\r\n');
}

const screen = (world: DemoWorld, id: string) => (world.screens[id] ??= opening(world, id));

function write({ world, emit }: DemoContext, id: string, text: string) {
  world.screens[id] = screen(world, id) + text;
  emit('terminal-data', id, text, ++world.seq);
}

/** The whole screen again, its last line at the bottom as a CLI's is. */
function replay({ world, emit }: DemoContext, id: string) {
  const text = screen(world, id);
  const above = Math.max(0, world.size.rows - text.split('\n').length);
  emit('terminal-reset', id, `${'\r\n'.repeat(above)}${text}`, ++world.seq, world.size);
}

function busy(context: DemoContext, id: string, on: boolean) {
  const run = context.world.running[id];
  if (run) run.busy = on;
  context.emit('cli-busy-state', id, on);
}

/** The result of a question's call: the option of the number typed, or what was written. */
function answered(question: { question: string; options: { label: string }[] }, typed: string): string {
  const label = question.options[Number(typed) - 1]?.label ?? typed;
  return `User has answered your questions: "${question.question}"="${label}". You can now continue.`;
}

/** The line typed, or sent from the chat: said, then answered a moment later. */
export function submit(context: DemoContext, id: string, text: string) {
  const { world, emit, later } = context;
  if (isShell(world, id)) return write(context, id, `\r\n${COMMAND_REPLY}\r\n$ `);
  const run = world.running[id];
  // Drawn before the line joins the conversation, or a new screen would have it twice.
  screen(world, id);
  const asked = world.transcripts[id]?.at(-1)?.message.content;
  const call = Array.isArray(asked) && asked[0]?.name === 'AskUserQuestion' ? asked[0] : null;
  const entry = call ? resultEntry(call.id, answered(call.input.questions[0], text), new Date().toISOString()) : userEntry(text, new Date().toISOString());
  (world.transcripts[id] ??= []).push(entry);
  if (run) run.attention = false;
  write(context, id, `${text}\r\n`);
  busy(context, id, true);
  emit('projects-changed', 'sessions');
  later(REPLY_AFTER_MS, () => {
    world.transcripts[id].push(agentEntry(REPLY, new Date().toISOString()));
    write(context, id, ['', ...reply(REPLY, world.size.cols), '', '> '].join('\r\n'));
    busy(context, id, false);
    emit('projects-changed', 'sessions');
  });
}

/** Keys as they are typed: echoed, kept until Enter. Escape alone stops the work. */
function input(context: DemoContext, [id, data]: any[]) {
  const { world } = context;
  if (data === ESC) busy(context, id, false);
  const keys = String(data).replaceAll(SEQUENCES, '').replaceAll(ESC, '');
  const [typed, ...rest] = keys.split('\r');
  const answering = world.running[id]?.attention;
  let line = world.typed[id] ?? '';
  line = [...typed].reduce((text, key) => (key === '\u007f' ? text.slice(0, -1) : key < ' ' && key !== '\n' ? text : text + key), line);
  world.typed[id] = line;
  if (!rest.length && !(answering && /^[1-9]$/.test(typed))) return { ok: true };
  world.typed[id] = '';
  if (line.trim() || answering) submit(context, id, line.trim());
  return { ok: true };
}

export const TERMINAL: Answers = {
  'attach-terminal': (context, [id]) => {
    replay(context, id);
    return { ok: true };
  },
  'detach-terminal': () => ({ ok: true }),
  'fit-terminal': (context, [id, cols, rows]) => {
    context.world.size = { cols, rows };
    replay(context, id);
    return context.world.size;
  },
  'unfit-terminal': ({ world }) => world.size,
  'terminal-input': input,
};
