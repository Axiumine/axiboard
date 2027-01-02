// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is known of the card chosen in the session map, with the ways to open it and its menu.
import type { ReactElement, ReactNode } from 'react';
import { contextTokens } from '../../../../shared/src/context-usage-text';
import type { MapRoot } from '../../../../shared/src/session-map/tree';
import type { MapNode, MapSession } from '../../../../shared/src/session-map/types';
import { counted, originSentence, questionFacts } from '../../../../shared/src/session-map/words';
import { confirmAndStopSession } from '../../app/shell/running';
import { useValue } from '../../state/useStore';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { agentsData } from '../agent-profiles/agents-view-state';
import { AgentName, CliMark, ProjectName, StateWord } from './MapCard';
import { showCardMenu, waysToOpen } from './map-menu';
import { MAP_WORDS } from './map-words';

interface DetailsProps {
  root: MapRoot;
  node: MapNode;
  /** The page beside the map is open. */
  isBeside: boolean;
  onChoose: (id: string | null) => void;
}

type Rows = readonly (readonly [string, ReactNode])[];

/** The rows that have something to say. */
function Facts({ rows }: Readonly<{ rows: Rows }>): ReactElement {
  return (
    <dl>
      {rows
        .filter(([, value]) => value !== null && value !== '')
        .map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
  );
}

function SessionLink({ session, onChoose }: Readonly<{ session: MapSession; onChoose: DetailsProps['onChoose'] }>): ReactElement {
  return (
    <button type="button" className="smap-link" onClick={() => onChoose(session.id)}>
      <span className={`row-state is-${session.state}`}>
        <span className="row-state-dot" />
      </span>
      {session.title}
    </button>
  );
}

/** The session that a card came from. */
function parentOf(node: MapNode, id: string): MapSession | null {
  for (const child of node.children) {
    if (child.id === id) return node.owner;
    const found = parentOf(child, id);
    if (found) return found;
  }
  return null;
}

function State({ session }: Readonly<{ session: MapSession }>): ReactElement {
  return (
    <>
      <StateWord state={session.state} />
      {session.state === 'stopped' ? null : (
        <button type="button" className="smap-stop" onClick={() => void confirmAndStopSession(session.id)}>
          Stop
        </button>
      )}
    </>
  );
}

function Agent({ agent }: Readonly<{ agent: MapSession['agent'] }>): ReactElement {
  const role = useValue(agentsData).rows.find(({ id }) => id === agent?.id)?.role;
  return (
    <>
      <AgentName agent={agent} />
      {role ? <small>{role}</small> : null}
    </>
  );
}

const COMES: Readonly<Record<NonNullable<MapSession['from']>['link'], string>> = { started: 'Started by', continued: 'Continues', asked: 'Asked from' };

function links({ root, node, onChoose }: DetailsProps): Rows {
  const parent = parentOf(root.node, node.id);
  const started = node.children.filter((child) => child.kind === 'session');
  const asked = node.children.filter((child) => child.kind === 'question').length;
  const made = node.children.length - started.length - asked;
  const top = { seen: { node: root.node, isVeiled: false, isDimmed: false, children: [] }, isLost: root.isLost };
  return [
    [COMES[node.owner.from?.link ?? 'started'], parent ? <SessionLink session={parent} onChoose={onChoose} /> : originSentence(top).replace(/^Started by /, '')],
    ['Started', started.length ? started.map(({ owner }) => <SessionLink key={owner.id} session={owner} onChoose={onChoose} />) : null],
    ['Asked', asked ? counted(asked, 'question') : null],
    ['Made', made ? counted(made, 'thing') : null],
  ];
}

function SessionFactsList(props: Readonly<DetailsProps>): ReactElement {
  const { owner } = props.node;
  const { track, squad, cli, model, messages, context, memory, pullRequest, at, startedAt } = owner;
  const rows: Rows = [
    ['State', <State key="state" session={owner} />],
    ['Project', <ProjectName key="project" project={owner.project} />],
    ['Track', track],
    ['Agent', <Agent key="agent" agent={owner.agent} />],
    ['Squad', squad],
    [
      'Runs on',
      <span key="cli" className="smap-runs">
        <CliMark cli={cli} /> {[MAP_WORDS.cli(cli), model].filter(Boolean).join(' · ')}
      </span>,
    ],
    ...links(props),
    ['Messages', messages > 0 ? String(messages) : null],
    ['Context', context === null ? null : `${contextTokens(context)} tokens`],
    ['Memory', memory === null ? null : MAP_WORDS.bytes(memory)],
    ['Pull request', pullRequest === null ? null : `#${pullRequest}`],
    ['Last activity', at === null ? null : MAP_WORDS.ago(at)],
    ['Began', startedAt === null ? null : MAP_WORDS.ago(startedAt)],
  ];
  return <Facts rows={rows} />;
}

function QuestionFactsList({ node, onChoose }: Readonly<DetailsProps>): ReactElement | null {
  if (node.kind !== 'question') return null;
  const [outcome] = questionFacts(node.question, MAP_WORDS);
  const { agent, cli, at } = node.question;
  const rows: Rows = [
    ['Asked by', <SessionLink key="by" session={node.owner} onChoose={onChoose} />],
    ['Answered by', <Agent key="agent" agent={agent} />],
    ['On', MAP_WORDS.cli(cli)],
    ['When', MAP_WORDS.ago(at)],
    ['Answer', outcome],
  ];
  return (
    <>
      <Facts rows={rows} />
      <p className="smap-note">Only how a question begins is kept, never its answer: that is in the session that asked.</p>
    </>
  );
}

function ThingFactsList({ node, onChoose }: Readonly<DetailsProps>): ReactElement | null {
  if (node.kind !== 'thing') return null;
  const { kind, place, note, at } = node.thing;
  const isPage = kind === 'page';
  const rows: Rows = [
    ['Made by', <SessionLink key="by" session={node.owner} onChoose={onChoose} />],
    [isPage ? 'Address' : 'Path', place],
    [isPage ? 'Served by' : 'Changed', note],
    ['Project', <ProjectName key="project" project={node.owner.project} />],
    ['When', at === null ? null : MAP_WORDS.ago(at)],
  ];
  return <Facts rows={rows} />;
}

function titleOf(node: MapNode): string {
  if (node.kind === 'session') return node.owner.title;
  return node.kind === 'question' ? `“${node.question.text}”` : node.thing.name;
}

export function MapDetails(props: Readonly<DetailsProps>): ReactElement {
  const { node, isBeside, onChoose } = props;
  return (
    <aside className="smap-details" aria-label="Details">
      <div className="smap-details-head">
        <h3>{titleOf(node)}</h3>
        <button type="button" className="smap-round" title="Its menu" aria-label="Its menu" aria-haspopup="menu" onClick={(event) => showCardMenu(node, { anchor: event.currentTarget })}>
          <Icon svg={PICONS.dots(14)} />
        </button>
        <button type="button" className="smap-round" title="Close the details" aria-label="Close the details" onClick={() => onChoose(null)}>
          <Icon svg={PICONS.x(13)} />
        </button>
      </div>
      <div className="smap-ways">
        {waysToOpen(node).map(({ key, label, icon, title, run }) => (
          <button key={key} type="button" className={key === 'beside' && isBeside ? 'is-on' : undefined} data-way={key} title={title} onClick={() => run(node)}>
            <Icon svg={icon} />
            {label}
          </button>
        ))}
      </div>
      {node.kind === 'session' ? <SessionFactsList {...props} /> : null}
      <QuestionFactsList {...props} />
      <ThingFactsList {...props} />
    </aside>
  );
}
