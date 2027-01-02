// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the Used and Catalog lists drawn: an agent's mark in its colour, what it runs on, the areas and the
// sessions under a row. A state is the shape of the mark, never its colour alone.
import type { AgentProfileRow, AgentSessionRow } from '@axiboard/shared/agent-profile';
import { agentSubLine } from '@axiboard/shared/agents-roster-list';
import { relativeTime } from '@axiboard/shared/session-rows';
import type { ReactNode } from 'react';
import { plainText, useTheme, type Theme } from '../../ui/kit';
import { Rows } from '../../ui/rows';
import { useCursor } from '../../ui/use-cursor';
import { agentColorOf } from './agent-color';
import type { AgentDoing } from './agents-doing';
import { cliName, plural } from './model';
import { isPassed, type RosterRow } from './roster';

interface Line {
  readonly title: string;
  readonly detail?: string;
  readonly mark?: string;
  readonly color: string;
  readonly indent?: number;
  readonly strong?: boolean;
}

type Names = ReadonlyMap<string, string>;

function stateMark({ figures, approved }: AgentProfileRow, doing: AgentDoing | undefined): string {
  if (figures.attention) return '!';
  if (!approved) return '?';
  if (!figures.running) return '◇';
  return doing === 'awaiting' ? '◌' : '●';
}

/** How many of its sessions run, and that one of them awaits something while none works. */
function runningMarks({ figures }: AgentProfileRow, doing: AgentDoing | undefined): string[] {
  if (!figures.running) return [];
  return [`${figures.running} running`, doing === 'awaiting' ? 'awaiting' : ''];
}

function agentLine(agent: AgentProfileRow, theme: Theme, doing: AgentDoing | undefined): Line {
  const { figures } = agent;
  const marks = [agent.approved ? '' : 'to approve', figures.proposals ? plural(figures.proposals, 'proposal') : '', ...runningMarks(agent, doing), agent.scheduled ? 'scheduled' : ''];
  const detail = [...marks, cliName(agent.cli), agentSubLine(agent)].filter(Boolean).join(' · ');
  return { title: agent.name, detail, mark: stateMark(agent, doing), color: agentColorOf(theme, agent.color), indent: 1 };
}

function sessionLine(session: AgentSessionRow, theme: Theme, projects: Names): Line {
  const detail = [projects.get(session.projectId ?? ''), session.cli ? cliName(session.cli) : '', relativeTime(session.startedAt, Date.now())].filter(Boolean).join(' · ');
  const title = session.title || 'New session';
  if (session.attention) return { title, detail, mark: '!', color: theme.warning, indent: 5 };
  return { title, detail, mark: session.running ? '●' : '·', color: session.running ? theme.ok : theme.muted, indent: 5 };
}

/** What the rows read beside themselves. */
interface Around {
  /** The names of the projects, by id, for the sessions under a row. */
  readonly projects: Names;
  /** What the sessions of each agent do (agents-doing.ts). */
  readonly doing: ReadonlyMap<string, AgentDoing>;
}

function lineOf(row: RosterRow, theme: Theme, { projects, doing }: Around): Line {
  if (row.kind === 'agent') return agentLine(row.agent, theme, doing.get(row.agent.id));
  if (row.kind === 'session') return sessionLine(row.session, theme, projects);
  if (row.kind === 'ready') return { title: row.agent.name, detail: row.agent.role, mark: '◇', color: agentColorOf(theme, row.agent.color), indent: 1 };
  if (row.kind === 'fold') return { title: `${row.open ? '▾' : '▸'} ${row.title} (${row.count})`, color: theme.accent };
  if (row.kind === 'heading') return { title: row.title, color: theme.accent, strong: true };
  if (row.kind === 'more') return { title: `All ${row.total} sessions`, color: theme.accent, indent: 5 };
  return { title: row.text, color: theme.muted, indent: 5 };
}

/** The mark takes the colour; a line with no mark is coloured whole. */
function RowText({ line, selected }: Readonly<{ line: Line; selected: boolean }>): ReactNode {
  const theme = useTheme();
  const plain = selected ? theme.selectedText : theme.text;
  const own = line.mark ? plain : line.color;
  const title = plainText(line.title);
  return (
    <>
      {line.indent ? <box width={line.indent} flexShrink={0} /> : null}
      {line.mark ? <text flexShrink={0} fg={line.color}>{`${line.mark} `}</text> : null}
      <box flexGrow={1} flexShrink={1} flexBasis={0} overflow="hidden">
        <text wrapMode="none" fg={own}>
          {line.strong ? <b>{title}</b> : title}
        </text>
      </box>
      {line.detail ? (
        <box flexShrink={1} maxWidth="55%" overflow="hidden" paddingLeft={1}>
          <text wrapMode="none" truncate fg={theme.muted}>
            {plainText(line.detail)}
          </text>
        </box>
      ) : null}
    </>
  );
}

interface RosterListProps extends Around {
  readonly rows: readonly RosterRow[];
  readonly focused: boolean;
  readonly empty: string;
  readonly onSelect: (row: RosterRow) => void;
  readonly onOpen: (row: RosterRow) => void;
}

const keyOf = (row: RosterRow): string => row.key;

export function RosterList({ rows, focused, projects, doing, empty, onSelect, onOpen }: RosterListProps): ReactNode {
  const theme = useTheme();
  const cursor = useCursor({ items: rows, keyOf, textOf: keyOf, focused, skips: isPassed, onSelect, onOpen });
  return (
    <Rows cursor={cursor} focused={focused} keyOf={keyOf} empty={empty}>
      {(row, selected) => <RowText line={lineOf(row, theme, { projects, doing })} selected={selected} />}
    </Rows>
  );
}
