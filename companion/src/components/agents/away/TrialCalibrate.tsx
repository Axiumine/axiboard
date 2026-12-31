// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Calibrate a reviewer: errors planted by rule in good diffs of a repository, and the same diffs as they are.

import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useAgentSend } from '@/agents/api';
import { AGENT_CLI_LABELS } from '@/agents/model';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { Section } from '@/components/project/Section';
import { colors } from '@/theme';
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import { calibrationScore, type CalibrationRow, type CalibrationRun, type TrialOverview } from '@axiboard/shared/agent-trials';
import { calibrationOutcome, calibrationText, TRIAL_WORDS } from '@axiboard/shared/agents-away-trials';
import { styles } from './parts';
import { TrialPlace } from './TrialPlace';
import { askBeforeSpending } from './TrialRunCard';

function Row({ row }: { row: CalibrationRow }) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable onPress={() => setOpen(!open)} style={styles.row} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Text style={styles.text}>
          <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={14} color={colors.textFaint} /> {row.subject} · {calibrationOutcome(row)}
        </Text>
      </Pressable>
      {open ? (
        <>
          {row.planted ? (
            <Text style={styles.note}>
              Planted in {row.planted.file}:{row.planted.line}
            </Text>
          ) : null}
          <Text style={styles.mono} selectable>
            {row.note || TRIAL_WORDS.noFinding}
          </Text>
        </>
      ) : null}
    </View>
  );
}

function Result({ last }: { last: CalibrationRun }) {
  if (last.state === 'running') {
    return (
      <Text style={styles.text} accessibilityLiveRegion="polite">
        Running · {last.done} of {last.total} questions
      </Text>
    );
  }
  const { found, planted, alarms, clean, unread } = calibrationScore(last.rows);
  return (
    <>
      <Text style={styles.strong}>
        Found {found} of {planted} planted errors, {alarms} false alarms on {clean} clean diffs.
      </Text>
      {unread ? <Text style={styles.text}>{unread} answers could not be read.</Text> : null}
      {last.state === 'done' ? null : <Text style={styles.text}>The calibration did not finish.</Text>}
      {last.error ? <Text style={styles.warn}>{last.error}</Text> : null}
      {last.rows.map((row) => (
        <Row key={`${row.commit}:${row.planted ? 'planted' : 'clean'}`} row={row} />
      ))}
    </>
  );
}

export function TrialCalibrate({ agent, trials, online }: { agent: AgentProfile; trials: TrialOverview; online: boolean }) {
  const [place, setPlace] = useState({ projectId: '', folder: '' });
  const pick = useCallback((part: { projectId?: string; folder: string }) => setPlace((before) => ({ ...before, ...part })), []);
  const { busy, send } = useAgentSend();
  const { busyWith, calibration } = trials;
  const calibrate = () => {
    const params: [string, string, string] = [agent.id, place.projectId, place.folder];
    const planned = async () => {
      const plan = await send('plan-agent-calibration', params);
      return plan && calibrationText(agent.name, AGENT_CLI_LABELS[agent.cli], plan);
    };
    return askBeforeSpending(planned, () => void send('start-agent-calibration', params));
  };
  return (
    <Section title={TRIAL_WORDS.calibrate}>
      <Text style={styles.note}>{TRIAL_WORDS.calibrateMeta}</Text>
      <TrialPlace projectId={place.projectId} folder={place.folder} onPick={pick} />
      <View style={styles.buttons}>
        {busyWith === agent.id && calibration?.state === 'running' ? <FactoryButton label="Stop" danger disabled={busy || !online} onPress={() => void send('stop-agent-trials', [])} /> : <FactoryButton label="Calibrate…" disabled={busy || !online || !!busyWith || !place.folder} onPress={() => void calibrate()} />}
      </View>
      {calibration ? <Result last={calibration} /> : null}
    </Section>
  );
}
