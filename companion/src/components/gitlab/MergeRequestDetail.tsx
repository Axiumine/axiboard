// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { Stack } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useLandingGuard } from '@/agents/quality/useLandingGuard';
import { PullConflicts } from '@/components/pulls/PullConflicts';
import { PullOverlap } from '@/components/pulls/PullOverlap';
import { ChatMarkdown } from '@/components/chat/ChatMarkdown';
import { DiffLines } from '@/components/git/DiffLines';
import { mono } from '@/components/git/diff-style';
import { Chips } from '@/components/form';
import { usePullRefresh } from '@/components/PullRefresh';
import { useIssueTexts, type TextTools } from '@/components/issues/useIssueTexts';
import { Sheet, type SheetOption } from '@/components/Sheet';
import { NoticeBar } from '@/components/actions/parts';
import { diffLines } from '@/git/model';
import {
  approvalText,
  errorTitle,
  eventLine,
  failureText,
  noticeOf,
  FILE_MARKS,
  MR_ACTION_COPY,
  mergeAdvice,
  mrActions,
  mrBadges,
  mrEditParams,
  mrKind,
  mrPart,
  openThreads,
  positionText,
  statusWords,
  type GitlabRef,
  type MergeOptions,
  type MergeRequestHead,
  type MrAction,
  type MrApprovals,
  type MrFile,
  type MrNote,
  type MrTimelineItem,
} from '@/gitlab/model';
import { editMergeRequest, reloadGitlab, setGitlabNotice, useGitlabNotice, useMergeRequestPart } from '@/gitlab/queries';
import { TextPrompt } from '@/components/TextPrompt';
import { DESCRIPTION, mrChanges, mrTexts, noteKey } from '@/issues/texts';
import { useAreaWidth } from '@/layout/size';
import { useGoneRow } from '@/overview/gone-rows';
import { setPullDraft } from '@/pulls/queries';
import { relativeTime } from '@/sessions/model';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { GitlabLink, Loading, MrIcon, openGitlabPage, openMergeRequest, openPipeline, openWrite, Pills, s, StatusIcon } from './parts';
import { MergeRequestCommits } from './MergeRequestCommits';
import { MergeRequestSide } from './MergeRequestSide';
import { MergeSheet } from './MergeSheet';
import { useStartOnItem } from '@/components/project/useStartOnItem';
import { mrKey, mrPrompt } from '@axiboard/shared/forge-prompts';
import type { GitlabProject } from '@axiboard/shared/remote/dto-gitlab';

type Tab = 'overview' | 'commits' | 'changes' | 'pipelines';

/**
 * A merge request as GitLab's page shows it: its head and what stands between it and the merge, with Merge, Approve and
 * a comment, and four tabs: Overview (the description and the discussions, each text with what may be done with it), Commits,
 * Changes (the files with their diffs) and Pipelines. Each change asks first, and the page is read again after it.
 */
export function MergeRequestDetail({ gitlabRef, iid, title }: { gitlabRef: GitlabRef; iid: number; title?: string }) {
  const online = useConnection((c) => c.status.state === 'online');
  const [tab, setTab] = useState<Tab>('overview');
  const [visited, setVisited] = useState<ReadonlySet<Tab>>(new Set(['overview']));
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const notice = useGitlabNotice(gitlabRef.projectId);
  const mayLand = useLandingGuard();
  const onItem = useStartOnItem(gitlabRef.projectId);
  const overview = useMergeRequestPart(gitlabRef, iid, 'overview');
  const changes = useMergeRequestPart(gitlabRef, iid, 'changes', visited.has('changes'));
  const pipelines = useMergeRequestPart(gitlabRef, iid, 'pipelines', visited.has('pipelines'));
  const commits = useMergeRequestPart(gitlabRef, iid, 'commits', visited.has('commits'));
  const pull = usePullRefresh(() => (online ? reloadGitlab(gitlabRef) : undefined));
  const part = mrPart(overview.data, 'overview');
  const head = part?.head;
  useGoneRow(gitlabRef.projectId, { kind: 'pull', repoPath: gitlabRef.folder, id: iid }, !!head && head.state !== 'opened');

  const [merging, setMerging] = useState<'merge' | 'merge-auto' | null>(null);
  const texts = part ? mrTexts(part.head, part.timeline.items, part.me) : [];
  const save = async (doing: string, params: Record<string, unknown>) => {
    setGitlabNotice(gitlabRef.projectId, { kind: 'busy', text: `${doing}…` });
    const answer = await editMergeRequest(gitlabRef, params);
    setGitlabNotice(gitlabRef.projectId, noticeOf(answer, 'Done.', 'GitLab did not do it.'));
  };
  const tools = useIssueTexts({
    texts,
    changes: mrChanges(iid),
    onChange: (doing, params) => {
      save(doing ?? '', params).catch(() => {});
    },
    onEdit: (text) => {
      const draftKey = `gitlab-mr-edit:${gitlabRef.folder}:${iid}:${text.id}`;
      setPullDraft(draftKey, text.body);
      openWrite(gitlabRef, 'mr', iid, { edit: text.id, draftKey });
    },
  });

  const choose = (next: Tab) => {
    setTab(next);
    setVisited(new Set([...visited, next]));
  };

  if (!overview.data) {
    return (
      <View style={s.center}>
        <Stack.Screen options={{ title: title || `!${iid}` }} />
        <Loading text="Reading the merge request…" />
      </View>
    );
  }
  if (!part || !head) {
    const failure = overview.data;
    return (
      <View style={s.center}>
        <Stack.Screen options={{ title: title || `!${iid}` }} />
        <Text style={s.emptyTitle}>{errorTitle('code' in failure ? failure.code : undefined)}</Text>
        <Text style={s.emptyText}>{('error' in failure && failure.error) || 'The merge request could not be read.'}</Text>
        <Pressable onPress={() => overview.refetch()} accessibilityRole="button">
          <Text style={s.link}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  const run = (action: MrAction) => {
    const copy = MR_ACTION_COPY[action];
    Alert.alert(copy.title, `!${head.iid} ${head.title}\n${head.sourceBranch} → ${head.targetBranch}\n\n${copy.text}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: copy.confirm,
        style: copy.destructive ? 'destructive' : 'default',
        onPress: async () => {
          setGitlabNotice(gitlabRef.projectId, { kind: 'busy', text: `${copy.title}…` });
          const answer = await editMergeRequest(gitlabRef, mrEditParams(action, head));
          setGitlabNotice(gitlabRef.projectId, noticeOf(answer, 'Done.', 'GitLab did not do it.'));
        },
      },
    ]);
  };

  const merge = async (action: 'merge' | 'merge-auto', options: MergeOptions) => {
    if (!(await mayLand(gitlabRef.projectId, gitlabRef.folder, head.sha))) return;
    await save(MR_ACTION_COPY[action].title, mrEditParams(action, head, options));
  };
  const advice = mergeAdvice(head);
  const actions = mrActions(head, part.approvals);
  const menuOptions: SheetOption[] = [
    ...actions.filter((action) => action !== 'approve').map((action) => ({ label: MR_ACTION_COPY[action].title, onPress: () => run(action), destructive: !!MR_ACTION_COPY[action].destructive })),
    { label: 'Edit title', onPress: () => setRenaming(true) },
    { label: 'Open in GitLab', onPress: () => openGitlabPage(head.url) },
    {
      label: 'Copy link',
      onPress: () => {
        Clipboard.setStringAsync(head.url).catch(() => {});
      },
    },
  ];

  const { host, fullPath, nameWithOwner } = overview.data as GitlabProject;
  const path = fullPath ?? nameWithOwner;
  const startSession = onItem.start && host && path ? () => onItem.start?.({ title: `!${head.iid} ${head.title}`, prompt: mrPrompt({ host, path }, head, gitlabRef.folder), planItem: { file: 'gitlab-mrs', itemText: mrKey(path, head.iid) } }) : null;

  return (
    <View style={s.screen}>
      <Stack.Screen options={{ title: `!${head.iid}` }} />
      <ScrollView refreshControl={pull} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Head head={head} />
        <MergeRequestSide
          gitlabRef={gitlabRef}
          head={head}
          onChange={(doing, params) => {
            save(doing, params).catch(() => {});
          }}
        />
        {head.state === 'opened' && head.hasConflicts ? (
          <PullConflicts projectId={gitlabRef.projectId} folder={gitlabRef.folder} remote={gitlabRef.remote} forge="gitlab" number={head.iid} base={head.targetBranch} branch={head.sourceBranch} project={host && path ? `${host} ${path}` : undefined} title={`!${head.iid} ${head.title}`} start={onItem.start} />
        ) : null}
        {head.state === 'opened' ? <PullOverlap projectId={gitlabRef.projectId} folder={gitlabRef.folder} remote={gitlabRef.remote} forge="gitlab" number={head.iid} onOpen={(other) => openMergeRequest(gitlabRef, other.number, other.title)} /> : null}
        <View style={[s.buttons, styles.pad]}>
          {head.state === 'opened' && advice.allowed ? (
            <Pressable onPress={() => setMerging(advice.auto ? 'merge-auto' : 'merge')} disabled={!online} style={({ pressed }) => [s.button, s.primary, pressed && s.pressed]} accessibilityRole="button">
              <Ionicons name="git-merge" size={14} color={colors.accent} />
              <Text style={[s.buttonText, s.primaryText]}>{advice.auto ? 'Merge when it passes' : 'Merge'}</Text>
            </Pressable>
          ) : null}
          {actions.includes('approve') ? (
            <Pressable onPress={() => run('approve')} disabled={!online} style={({ pressed }) => [s.button, pressed && s.pressed]} accessibilityRole="button">
              <Ionicons name="checkmark" size={14} color={colors.textDim} />
              <Text style={s.buttonText}>Approve</Text>
            </Pressable>
          ) : null}
          {head.state === 'closed' ? (
            <Pressable onPress={() => run('reopen')} disabled={!online} style={({ pressed }) => [s.button, pressed && s.pressed]} accessibilityRole="button">
              <Text style={s.buttonText}>Reopen</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={() => openWrite(gitlabRef, 'mr', iid, { draftKey: `gitlab-mr-comment:${gitlabRef.folder}:${iid}`, close: head.state === 'opened' ? '1' : '', reopen: head.state === 'closed' ? '1' : '' })} style={({ pressed }) => [s.button, pressed && s.pressed]} accessibilityRole="button">
            <Ionicons name="chatbubble-outline" size={14} color={colors.textDim} />
            <Text style={s.buttonText}>Comment</Text>
          </Pressable>
          {startSession ? (
            <Pressable onPress={startSession} disabled={!online} style={({ pressed }) => [s.button, pressed && s.pressed]} accessibilityRole="button">
              <Ionicons name="play-outline" size={14} color={colors.textDim} />
              <Text style={s.buttonText}>Start a session</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={() => setMenu(true)} style={({ pressed }) => [s.button, pressed && s.pressed]} accessibilityRole="button" accessibilityLabel="More actions">
            <Ionicons name="ellipsis-horizontal" size={16} color={colors.textDim} />
          </Pressable>
        </View>
        {notice ? <NoticeBar notice={notice} onClose={() => setGitlabNotice(gitlabRef.projectId, null)} /> : null}
        <MergeBox head={head} approvals={part.approvals} advice={advice.reason} threads={openThreads(part.timeline.items)} onPipeline={(id) => openPipeline(gitlabRef, id)} />
        <View style={styles.tabs}>
          <Chips
            items={[
              { key: 'overview', label: 'Overview' },
              { key: 'commits', label: 'Commits' },
              { key: 'changes', label: `Changes${head.changesCount ? ` (${head.changesCount})` : ''}` },
              { key: 'pipelines', label: 'Pipelines' },
            ]}
            selected={tab}
            onSelect={choose}
          />
        </View>
        {tab === 'overview' ? <Overview gitlabRef={gitlabRef} head={head} items={part.timeline.items} truncated={part.timeline.truncated} timelineError={part.timeline.error} tools={tools} /> : null}
        {tab === 'commits' ? <MergeRequestCommits commits={mrPart(commits.data, 'commits')} loading={commits.isLoading} failure={commits.data && !mrPart(commits.data, 'commits') ? failureText('error' in commits.data ? commits.data : undefined, 'The commits could not be read.') : undefined} url={head.url} /> : null}
        {tab === 'changes' ? <Changes files={mrPart(changes.data, 'changes')} loading={changes.isLoading} failure={changes.data && !mrPart(changes.data, 'changes') && 'error' in changes.data ? changes.data.error : undefined} /> : null}
        {tab === 'pipelines' ? <Pipelines gitlabRef={gitlabRef} answer={mrPart(pipelines.data, 'pipelines')} loading={pipelines.isLoading} /> : null}
        <View style={[s.buttons, styles.pad]}>
          <GitlabLink url={head.url} />
        </View>
      </ScrollView>
      {onItem.sheet}
      {tools.sheet}
      {merging ? (
        <MergeSheet
          head={head}
          action={merging}
          onMerge={(options) => {
            merge(merging, options).catch(() => {});
          }}
          onClose={() => setMerging(null)}
        />
      ) : null}
      <Sheet visible={menu} title={`!${head.iid}`} options={menuOptions} onClose={() => setMenu(false)} />
      <TextPrompt
        visible={renaming}
        title="Edit title"
        initialValue={head.title}
        autoCapitalize="sentences"
        onClose={() => setRenaming(false)}
        onSubmit={(text) => {
          if (text && text !== head.title) save('Saving the title', { kind: 'title', iid: head.iid, title: text }).catch(() => {});
        }}
      />
    </View>
  );
}

function Head({ head }: { head: MergeRequestHead }) {
  return (
    <View style={styles.head}>
      <MrIcon kind={mrKind(head)} size={22} />
      <View style={s.flex}>
        <Text style={styles.title}>{head.title}</Text>
        <Text style={s.faint}>
          {head.ref} · {head.author.name || head.author.username} · {relativeTime(head.createdAt)}
        </Text>
        <Text style={styles.branches}>
          {head.sourceBranch} → {head.targetBranch}
        </Text>
        <Pills badges={mrBadges(head)} />
      </View>
    </View>
  );
}

/** What stands between the merge request and its merge, as GitLab's merge box says it. */
function MergeBox({ head, approvals, advice, threads, onPipeline }: { head: MergeRequestHead; approvals: MrApprovals | null; advice: string | null; threads: number; onPipeline: (id: number) => void }) {
  if (head.state === 'merged')
    return (
      <View style={[s.card, styles.pad]}>
        <Text style={s.text}>
          Merged{head.mergedBy ? ` by ${head.mergedBy.username}` : ''} {relativeTime(head.mergedAt)}.
        </Text>
      </View>
    );
  if (head.state === 'closed')
    return (
      <View style={[s.card, styles.pad]}>
        <Text style={s.text}>
          Closed{head.closedBy ? ` by ${head.closedBy.username}` : ''} {relativeTime(head.closedAt)}.
        </Text>
      </View>
    );
  const approval = approvals && approvalText(approvals);
  return (
    <View style={[s.card, styles.pad]}>
      {head.pipeline ? (
        <Pressable onPress={() => head.pipeline?.id && onPipeline(head.pipeline.id)} disabled={!head.pipeline.id} style={styles.pipelineLine} accessibilityRole="button">
          <StatusIcon status={head.pipeline.status} />
          <Text style={s.text}>Pipeline {statusWords(head.pipeline.status).toLowerCase()}</Text>
        </Pressable>
      ) : null}
      {approval ? <Text style={s.text}>{approval}</Text> : null}
      {threads ? (
        <Text style={[s.text, { color: colors.attention }]}>
          {threads} unresolved thread{threads === 1 ? '' : 's'}
        </Text>
      ) : null}
      <Text style={head.mergeability.tone === 'ok' ? [s.text, { color: colors.running }] : s.text}>{head.mergeability.text || 'GitLab has not checked the merge yet.'}</Text>
      {advice ? <Text style={s.faint}>{advice}</Text> : null}
      {head.mergeError ? <Text style={[s.faint, { color: colors.danger }]}>{head.mergeError}</Text> : null}
    </View>
  );
}

function Overview({ gitlabRef, head, items, truncated, timelineError, tools }: { gitlabRef: GitlabRef; head: MergeRequestHead; items: readonly MrTimelineItem[]; truncated: boolean; timelineError: string | null; tools: TextTools }) {
  const width = useAreaWidth() - spacing.lg * 2;
  return (
    <View style={styles.pad}>
      {head.description.trim() ? <ChatMarkdown text={head.description} width={width} /> : <Text style={s.faint}>No description.</Text>}
      {tools.under(DESCRIPTION)}
      <Text style={[s.sectionTitle, styles.gap]}>Discussion</Text>
      {timelineError ? <Text style={[s.faint, { color: colors.danger }]}>The discussion could not be read: {timelineError}</Text> : null}
      {items.length ? items.map((item) => <TimelineRow key={`${item.kind}${item.id}`} gitlabRef={gitlabRef} iid={head.iid} item={item} width={width} tools={tools} />) : <Text style={s.faint}>Nothing here yet.</Text>}
      {truncated ? <Text style={s.faint}>Only the first part of the discussion is shown. The rest is on GitLab.</Text> : null}
    </View>
  );
}

function NoteView({ note, width, tools }: { note: MrNote; width: number; tools: TextTools }) {
  return (
    <View style={styles.note}>
      <Text style={s.faint}>
        {note.author.name || note.author.username} · {relativeTime(note.createdAt)}
        {note.edited ? ' · edited' : ''}
      </Text>
      <ChatMarkdown text={note.body} width={width - spacing.md * 2} />
      {tools.under(noteKey(note))}
    </View>
  );
}

function TimelineRow({ gitlabRef, iid, item, width, tools }: { gitlabRef: GitlabRef; iid: number; item: MrTimelineItem; width: number; tools: TextTools }) {
  if (item.kind === 'event')
    return (
      <Text style={[s.faint, styles.event]}>
        {eventLine(item)} · {relativeTime(item.createdAt)}
      </Text>
    );
  if (item.kind === 'note')
    return (
      <View style={s.card}>
        <NoteView note={item.note} width={width} tools={tools} />
      </View>
    );
  const resolve = async () => {
    setGitlabNotice(gitlabRef.projectId, { kind: 'busy', text: item.resolved ? 'Reopening the thread…' : 'Resolving the thread…' });
    const answer = await editMergeRequest(gitlabRef, { kind: item.resolved ? 'unresolve' : 'resolve', iid, discussionId: item.id });
    setGitlabNotice(gitlabRef.projectId, noticeOf(answer, 'Done.', 'GitLab did not do it.'));
  };
  return (
    <View style={[s.card, item.resolved && styles.resolved]}>
      {item.position ? <Text style={s.mono}>{positionText(item.position)}</Text> : null}
      {item.notes.map((note) => (
        <NoteView key={note.id} note={note} width={width} tools={tools} />
      ))}
      <View style={s.buttons}>
        <Pressable onPress={() => openWrite(gitlabRef, 'mr', iid, { thread: item.id })} style={({ pressed }) => [s.button, pressed && s.pressed]} accessibilityRole="button">
          <Text style={s.buttonText}>Reply</Text>
        </Pressable>
        {item.resolvable ? (
          <Pressable onPress={resolve} style={({ pressed }) => [s.button, pressed && s.pressed]} accessibilityRole="button">
            <Text style={s.buttonText}>{item.resolved ? 'Reopen thread' : 'Resolve'}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function Changes({ files, loading, failure }: { files: ReturnType<typeof mrPart<'changes'>>; loading: boolean; failure: string | undefined }) {
  if (loading || (!files && !failure)) return <Loading text="Reading the changes…" />;
  if (!files) return <Text style={[s.faint, styles.pad]}>{failure || 'The changes could not be read.'}</Text>;
  const added = files.files.reduce((sum, file) => sum + file.insertions, 0);
  const removed = files.files.reduce((sum, file) => sum + file.deletions, 0);
  return (
    <View>
      <Text style={[s.faint, styles.pad]}>
        {files.files.length} file{files.files.length === 1 ? '' : 's'} changed, <Text style={{ color: colors.running }}>+{added}</Text> <Text style={{ color: colors.danger }}>-{removed}</Text>
        {files.truncated ? ' (more on GitLab)' : ''}
      </Text>
      {files.files.map((file) => (
        <FileRow key={`${file.oldPath}>${file.path}`} file={file} />
      ))}
    </View>
  );
}

function FileRow({ file }: { file: MrFile }) {
  const [open, setOpen] = useState(false);
  const lines = useMemo(() => (open ? diffLines(file.diff) : []), [open, file.diff]);
  return (
    <View>
      <Pressable onPress={() => setOpen(!open)} style={({ pressed }) => [styles.file, pressed && s.pressed]} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={13} color={colors.textFaint} />
        <Text style={styles.mark}>{FILE_MARKS[file.status]}</Text>
        <Text style={styles.fileName} numberOfLines={1}>
          {file.path}
        </Text>
        <Text style={styles.stats}>
          <Text style={{ color: colors.running }}>+{file.insertions}</Text> <Text style={{ color: colors.danger }}>-{file.deletions}</Text>
        </Text>
      </Pressable>
      {open ? (
        file.diff ? (
          <ScrollView horizontal style={styles.diff} contentContainerStyle={styles.diffContent}>
            <View>
              <DiffLines lines={lines} filename={file.path} style={styles.line} />
            </View>
          </ScrollView>
        ) : (
          <Text style={styles.noPatch}>{file.tooLarge ? 'The change is too large to show here.' : 'GitLab left the diff out.'}</Text>
        )
      ) : null}
    </View>
  );
}

function Pipelines({ gitlabRef, answer, loading }: { gitlabRef: GitlabRef; answer: ReturnType<typeof mrPart<'pipelines'>>; loading: boolean }) {
  if (loading || !answer) return loading ? <ActivityIndicator color={colors.accent} style={styles.pad} /> : <Text style={[s.faint, styles.pad]}>The pipelines could not be read.</Text>;
  if (!answer.pipelines.length) return <Text style={[s.faint, styles.pad]}>This merge request has no pipelines.</Text>;
  return (
    <View>
      {answer.pipelines.map((pipeline) => (
        <Pressable key={pipeline.id} onPress={() => openPipeline(gitlabRef, pipeline.id)} style={({ pressed }) => [s.rowLine, pressed && s.pressed]} accessibilityRole="button">
          <StatusIcon status={pipeline.status} size={18} />
          <View style={s.flex}>
            <Text style={s.text}>
              #{pipeline.id} · {statusWords(pipeline.status)}
            </Text>
            <Text style={s.faint}>
              {pipeline.ref} · {pipeline.sha.slice(0, 8)} · {relativeTime(pipeline.updatedAt ?? pipeline.createdAt)}
            </Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 48 },
  pad: { marginHorizontal: spacing.lg, marginTop: spacing.md },
  gap: { marginTop: spacing.lg, marginBottom: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
  title: { color: colors.text, fontSize: 17, fontWeight: '700', lineHeight: 24 },
  branches: { color: '#9aa0e0', fontSize: 12, marginTop: 3 },
  pipelineLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  tabs: { paddingHorizontal: spacing.lg, marginTop: spacing.lg },
  event: { paddingVertical: 4 },
  note: { gap: 2, paddingVertical: spacing.xs },
  resolved: { opacity: 0.7 },
  file: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  mark: { width: 14, fontFamily: mono, fontSize: 12, fontWeight: '700', color: colors.textDim, textAlign: 'center' },
  fileName: { flex: 1, color: colors.text, fontSize: 13, fontFamily: mono },
  stats: { fontSize: 12, fontFamily: mono },
  diff: { backgroundColor: '#14141a' },
  diffContent: { paddingVertical: spacing.xs, paddingHorizontal: spacing.sm },
  line: { fontFamily: mono, fontSize: 12, lineHeight: 16, paddingHorizontal: 4 },
  noPatch: { color: colors.textFaint, fontSize: 13, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
});
