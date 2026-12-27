// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The screen of a merge queue that is off: what it does, what turning it on meets in the repository, and the effects
// to know about before.
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { MergeQueueRepository, MergeQueueSetup, MergeQueueState, QueueLanding } from '../../../common/ipc/merge-queue-api';
import type { PProject } from '../projects/types';
import { useTabState } from '../factory/tab-state';
import { errorMessage, useFactoryRequest } from '../factory/use-request';
import { pathBasename } from '../worktrees/worktrees-list';
import { queueApi } from './use-merge-queue';

const INTRO = 'When several sessions work on a repository at once, each sends its finished commit to the merge queue instead of pushing. ' + 'The queue checks the commits together, lands only those that pass, and hands a commit that breaks the check back to the session that sent it.';

type Setup = { setup: MergeQueueSetup; error: null } | { setup: null; error: string };

/** What turning it on would meet; read when the screen shows and on "Check again". */
function useSetup(projectId: string): { loaded: Setup | null; again: () => void } {
  const [loaded, setLoaded] = useState<Setup | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    const done = (next: Setup): void => {
      if (live) setLoaded(next);
    };
    queueApi()
      ?.getMergeQueueSetup?.(projectId)
      .then(
        (answer) => done('error' in answer ? { setup: null, error: answer.error } : { setup: answer, error: null }),
        (cause: unknown) => done({ setup: null, error: errorMessage(cause) }),
      );
    return () => {
      live = false;
    };
  }, [projectId, round]);
  const again = useCallback(() => {
    setLoaded(null);
    setRound((before) => before + 1);
  }, []);
  return { loaded, again };
}

function Missing({ command, again }: Readonly<{ command: string; again: () => void }>): ReactElement {
  return (
    <>
      <p className="fx-intro-text">The queue needs a program that is not installed (git-mq). Install it from Installers: open the Commands palette of a session, choose the Installers tab and run git-mq. Or run this in a terminal:</p>
      <code className="mq-command">{command}</code>
      <div>
        <button type="button" className="fx-btn" onClick={again}>
          Check again
        </button>
      </div>
    </>
  );
}

function Check({ repository }: Readonly<{ repository: MergeQueueRepository }>): ReactElement {
  if (repository.ownConfig !== null) {
    return (
      <>
        <p className="fx-intro-text">This repository has its own .mq.toml: its checks, hooks and strategy are used as they are, and run on this computer.</p>
        <pre className="mq-log" tabIndex={0} aria-label="The repository's .mq.toml">
          {repository.ownConfig}
        </pre>
      </>
    );
  }
  if (!repository.check) return <p className="fx-intro-text fx-error">No command that checks this repository was found. Set the check command of this folder in the software factory's settings first: the queue is only as good as its check.</p>;
  return (
    <>
      <p className="fx-intro-text">Each batch is checked on this computer with this command:</p>
      <code className="mq-command">{repository.gate}</code>
    </>
  );
}

function modes(branch: string, integration: string): [QueueLanding, string][] {
  return [
    ['direct', `Land on ${branch} by itself`],
    ['approve', `Check, then wait for your yes before landing on ${branch}`],
    ['integration', `Land on the branch ${integration} first, and take it to ${branch} with one pull request`],
  ];
}

/** What turning it on writes; null when it writes nothing. */
function writtenText({ ownConfig, noHooks }: MergeQueueRepository): string | null {
  const config = ownConfig === null ? 'Writes .mq.toml in the main folder, kept out of git' : null;
  if (noHooks !== null) return config ? `${config}.` : null;
  return config ? `${config}, and two git hooks in the repository.` : 'Installs two git hooks in the repository.';
}

/** The queue is the repository's: another project may have it on already, and its choice of how commits land is shared. */
function Shared({ repository, landing }: Readonly<{ repository: MergeQueueRepository; landing: QueueLanding }>): ReactElement | null {
  const { shared } = repository;
  if (!shared) return null;
  const names = shared.projects.join(', ');
  return (
    <div className="fx-note" role="note">
      The queue of this repository is on for {names}: its hooks stop direct pushes from this project too, and only a project that turns it on gets the tools for its sessions.
      {landing === shared.landing ? null : <strong> The way commits land that you chose changes it for {names} too.</strong>}
    </div>
  );
}

function Effects({ repository, landing, integration }: Readonly<{ repository: MergeQueueRepository; landing: QueueLanding; integration: string }>): ReactElement {
  const target = landing === 'integration' ? integration : (repository.branch ?? 'the target branch');
  const hooks = repository.noHooks ?? `The hooks stop a direct push to ${target}, yours too, and an agent's commit on it in the main folder. A repository with hooks of its own, or with core.hooksPath set, gets none.`;
  const written = writtenText(repository);
  return (
    <ul className="fx-points">
      {written ? <li>{written}</li> : null}
      <li>{hooks}</li>
      {landing === 'integration' ? <li>Creates the branch {integration} on origin, if it is not there.</li> : null}
      <li>Sessions of this project get tools to send their commits, and are told how to use them.</li>
      <li>Turning the queue off takes back what was written{repository.shared ? ', once no project of this repository has it on' : ''}.</li>
    </ul>
  );
}

interface ChoiceProps {
  repositories: MergeQueueSetup['repositories'];
  chosen: string;
  onChoose: (root: string) => void;
}

function RepositoryChoice({ repositories, chosen, onChoose }: Readonly<ChoiceProps>): ReactElement {
  if (repositories.length < 2)
    return (
      <p className="fx-intro-text">
        Repository: <span className="mono">{chosen}</span>
      </p>
    );
  return (
    <label className="fx-intro-text">
      Repository{' '}
      <select className="ws-select" value={chosen} onChange={(event) => onChoose(event.target.value)}>
        {repositories.map((one) => (
          <option key={one.root} value={one.root}>
            {pathBasename(one.root)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** How commits will land: what was chosen, else what a project that has the queue on already chose, else by itself. */
function useLanding(projectId: string, repository: MergeQueueRepository | undefined): [QueueLanding, (landing: QueueLanding) => void] {
  const [picked, setLanding] = useTabState<QueueLanding | null>(projectId, 'mq-landing', null);
  return [picked ?? repository?.shared?.landing ?? 'direct', setLanding];
}

/** It needs the branch it starts from, and a check: the one found, or its own file's. */
const canTurnOn = ({ branch, check, ownConfig }: MergeQueueRepository): boolean => branch !== null && (check !== '' || ownConfig !== null);

interface LandingModesProps {
  projectId: string;
  branch: string | null;
  integration: string;
  landing: QueueLanding;
  onChoose: (landing: QueueLanding) => void;
}

function LandingModes({ projectId, branch, integration, landing, onChoose }: Readonly<LandingModesProps>): ReactElement {
  return (
    <fieldset className="mq-modes">
      <legend className="fx-intro-text">How commits land</legend>
      {modes(branch ?? 'the default branch', integration).map(([value, label]) => (
        <label key={value} className="ws-check">
          <input type="radio" name={`mq-landing-${projectId}`} checked={landing === value} onChange={() => onChoose(value)} />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  );
}

interface FormProps {
  project: PProject;
  setup: MergeQueueSetup;
  onChanged: () => void;
}

function Form({ project, setup, onChanged }: Readonly<FormProps>): ReactElement {
  const [root, setRoot] = useTabState(project.id, 'mq-repository', '');
  const [, setWarnings] = useTabState<readonly string[] | null>(project.id, 'mq-warnings', null);
  const { error, busy, run } = useFactoryRequest();
  const repository = setup.repositories.find((one) => one.root === root) ?? setup.repositories.at(0);
  const [landing, setLanding] = useLanding(project.id, repository);
  if (!repository) return <p className="fx-intro-text">No folder of this project is in a git repository with a remote named origin, where the queue lands.</p>;
  const { branch } = repository;
  const turnOn = (): Promise<boolean> =>
    run(async () => {
      const answer = await window.api.activateMergeQueue(project.id, { repository: repository.root, landing });
      if ('error' in answer) return answer;
      setWarnings(answer.warnings);
      onChanged();
      return answer;
    });
  return (
    <>
      <RepositoryChoice repositories={setup.repositories} chosen={repository.root} onChoose={setRoot} />
      <Check repository={repository} />
      <Shared repository={repository} landing={landing} />
      {branch === null ? <p className="fx-intro-text fx-error">The default branch of origin is not known. Run "git remote set-head origin --auto" in the main folder first.</p> : null}
      <LandingModes projectId={project.id} branch={branch} integration={setup.integrationBranch} landing={landing} onChoose={setLanding} />
      <h4 className="fx-title">Before you turn it on</h4>
      <Effects repository={repository} landing={landing} integration={setup.integrationBranch} />
      {error ? (
        <div className="fx-error" role="alert">
          {error}
        </div>
      ) : null}
      <div>
        <button
          type="button"
          className="fx-btn fx-btn-primary"
          disabled={busy || !canTurnOn(repository)}
          onClick={() => {
            void turnOn();
          }}
        >
          {busy ? 'Turning it on...' : 'Turn on the merge queue'}
        </button>
      </div>
    </>
  );
}

function Body({ project, onChanged }: Readonly<{ project: PProject; onChanged: () => void }>): ReactElement {
  const { loaded, again } = useSetup(project.id);
  if (!loaded) return <p className="fx-intro-text">Looking at the project's repositories...</p>;
  if (loaded.error !== null)
    return (
      <div className="fx-error" role="alert">
        {loaded.error}{' '}
        <button type="button" className="fx-link-btn" onClick={again}>
          Try again
        </button>
      </div>
    );
  const { setup } = loaded;
  return setup.installed ? <Form project={project} setup={setup} onChanged={onChanged} /> : <Missing command={setup.installCommand} again={again} />;
}

export function QueueGate({ project, state, onChanged }: Readonly<{ project: PProject; state: MergeQueueState; onChanged: () => void }>): ReactElement {
  return (
    <section className="fx-intro" aria-label="Turn on the merge queue">
      <h3 className="fx-title">Merge queue</h3>
      <p className="fx-intro-text">{INTRO}</p>
      {state.unsupported ? (
        <p className="fx-intro-text" role="note">
          {state.unsupported}
        </p>
      ) : (
        <Body project={project} onChanged={onChanged} />
      )}
    </section>
  );
}
