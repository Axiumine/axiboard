// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A card of the session map: a session, a question to an agent, or what a session made. The same in the map and in the tree.
import { memo } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import { ROW_STATE_WORDS } from '../../../../shared/src/session-state-word';
import type { SeenNode } from '../../../../shared/src/session-map/filters';
import type { MapQuestion, MapSession, MapThing } from '../../../../shared/src/session-map/types';
import { VEILED, figures, questionFacts, sessionFacts, thingFacts } from '../../../../shared/src/session-map/words';
import { useValue } from '../../state/useStore';
import { Icon } from '../../ui/Icon';
import { ICONS, PICONS } from '../../ui/icons';
import { cliIconClass, harnessIcon } from '../../ui/utils';
import { AgentMark } from '../agent-profiles/agent-look';
import { agentsData } from '../agent-profiles/agents-view-state';
import { htmlElements } from '../project-page/html-elements';
import { projectHelpers } from '../projects/helpers-island';
import { MAP_WORDS } from './map-words';

/** A session's project, which answers to a right click of its own. */
export function ProjectName({ project, size = 15 }: Readonly<{ project: MapSession['project']; size?: number }>): ReactElement {
  const known = projectHelpers().findTreeProject(project.id);
  return (
    <span className="smap-project" data-project={project.id ?? undefined}>
      {known ? htmlElements(projectHelpers().markHtml(known, size)) : null}
      <span className="smap-cut">{project.name}</span>
    </span>
  );
}

/** An agent under the name it has now; one that was deleted keeps the last. */
export function AgentName({ agent }: Readonly<{ agent: MapSession['agent'] }>): ReactElement {
  const { rows } = useValue(agentsData);
  if (!agent) return <span className="smap-agent is-none">No agent</span>;
  const now = rows.find(({ id }) => id === agent.id);
  return (
    <span className="smap-agent" data-agent={now?.id}>
      <AgentMark icon={now?.icon ?? 'sparkle'} color={now?.color ?? 'indigo'} size={16} />
      <span className="smap-cut">{now?.name ?? agent.name}</span>
    </span>
  );
}

export function CliMark({ cli, size = 12 }: Readonly<{ cli: string; size?: number }>): ReactElement {
  const svg = cli === 'terminal' ? ICONS.terminal(size) : harnessIcon(cli, size, cliIconClass(cli));
  return (
    <span className="smap-cli" title={MAP_WORDS.cli(cli)}>
      <Icon svg={svg} />
    </span>
  );
}

export function StateWord({ state }: Readonly<{ state: MapSession['state'] }>): ReactElement {
  return (
    <span className={`row-state is-${state}`}>
      <span className="row-state-dot" />
      <span className="row-state-word">{ROW_STATE_WORDS[state]}</span>
    </span>
  );
}

function SessionBody({ session }: Readonly<{ session: MapSession }>): ReactElement {
  const { track, squad, memory } = session;
  return (
    <>
      <span className="smap-line">
        <StateWord state={session.state} />
        <ProjectName project={session.project} />
      </span>
      <span className="smap-title">{session.title}</span>
      <span className="smap-line">
        <AgentName agent={session.agent} />
        {track ? <span className="smap-cut">{track}</span> : null}
        {squad ? (
          <span className="smap-chip" title={`Squad: ${squad}`}>
            {squad}
          </span>
        ) : null}
      </span>
      <span className="smap-line smap-figures">
        <CliMark cli={session.cli} />
        {figures(session, MAP_WORDS).map((figure) => (
          <span key={figure}>{figure}</span>
        ))}
        {memory === null ? null : <span className="smap-end">{MAP_WORDS.bytes(memory)}</span>}
      </span>
    </>
  );
}

function QuestionBody({ question }: Readonly<{ question: MapQuestion }>): ReactElement {
  const [outcome, when] = questionFacts(question, MAP_WORDS);
  return (
    <>
      <span className="smap-line">
        <AgentName agent={question.agent} />
        <span className={`smap-chip is-${question.outcome}`}>{outcome}</span>
      </span>
      <span className="smap-title">“{question.text}”</span>
      <span className="smap-line smap-figures">
        <CliMark cli={question.cli} />
        <span>{when}</span>
      </span>
    </>
  );
}

const THING_ICONS: Readonly<Record<MapThing['kind'], string>> = { file: PICONS.file(14), document: PICONS.note(14), page: PICONS.globe(14), more: PICONS.list(14) };

function ThingBody({ thing }: Readonly<{ thing: MapThing }>): ReactElement {
  return (
    <>
      <span className="smap-line smap-name">
        <Icon svg={THING_ICONS[thing.kind]} />
        <span className="smap-cut">{thing.name}</span>
      </span>
      <span className="smap-line smap-figures">
        {thing.place ? (
          <span className="smap-cut smap-place" title={thing.place}>
            <bdi>{thing.place}</bdi>
          </span>
        ) : null}
        <span>{thingFacts(thing, MAP_WORDS).join(' · ')}</span>
      </span>
    </>
  );
}

function CardBody({ seen: { node, isVeiled } }: Readonly<{ seen: SeenNode }>): ReactElement {
  if (isVeiled) return <span className="smap-line">{VEILED}</span>;
  if (node.kind === 'session') return <SessionBody session={node.owner} />;
  return node.kind === 'question' ? <QuestionBody question={node.question} /> : <ThingBody thing={node.thing} />;
}

/** All that a card says, for who reads with their ears. */
function spoken({ node, isVeiled }: SeenNode): string {
  if (isVeiled) return VEILED;
  if (node.kind === 'session') return [node.owner.title, node.owner.project.name, ...sessionFacts(node.owner, MAP_WORDS)].join(', ');
  if (node.kind === 'question') return [`Question to ${node.question.agent.name}`, node.question.text, ...questionFacts(node.question, MAP_WORDS)].join(', ');
  return [node.thing.name, ...thingFacts(node.thing, MAP_WORDS)].join(', ');
}

export interface MapCardProps {
  seen: SeenNode;
  /** Out of the chain of the card chosen, or of the filters. */
  isFaint: boolean;
  isChosen: boolean;
  /** Its place in the map; none in the tree. */
  style?: CSSProperties | undefined;
}

function cardClass({ seen, isFaint, isChosen }: MapCardProps): string {
  const { node, isVeiled, isDimmed } = seen;
  const kind = node.kind === 'session' ? `is-session is-${node.owner.state}` : `is-${node.kind}`;
  return ['smap-card', kind, isVeiled && 'is-veiled', isDimmed && 'is-dimmed', isFaint && 'is-faint', isChosen && 'is-chosen'].filter(Boolean).join(' ');
}

/** The map hears the clicks and the keys of its cards (SessionMap.tsx). */
export const MapCard = memo(function MapCard(props: Readonly<MapCardProps>): ReactElement {
  const { seen, isChosen, style } = props;
  return (
    <div className={cardClass(props)} data-card={seen.node.id} role="button" tabIndex={0} aria-pressed={isChosen} aria-label={spoken(seen)} style={style}>
      <CardBody seen={seen} />
    </div>
  );
});
