// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type Ref } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Switch, Text, View, type LayoutChangeEvent } from 'react-native';
import { useKeyboardState } from 'react-native-keyboard-controller';
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';

import { askAbout } from '@/agents/ask/about';
import { useCanAsk } from '@/agents/ask/reads';
import { paint, terminalLook } from '@/app-theme/active';
import { useFileOpener } from '@/components/chat/OpenFile';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { FindBar } from '@/components/files/FindBar';
import type { FindOptions, FindResult } from '@/editor/bridge';
import type { FindTarget } from '@/files/find';
import { useLayoutClass } from '@/layout/size';
import { onDesktopEvent, request, useConnection } from '@/store/connection';
import { useAppActive } from '@/terminal/app-active';
import { attachTerminal, detachTerminal } from '@/terminal/attachments';
import { onTerminalCommand } from '@/terminal/commands';
import { createFitWatch } from '@/terminal/fit-watch';
import { cardFontSize } from '@/sessions/overview-layout';
import { typeIn } from '@/sessions/type-in';
import { DEFAULT_FONT_SIZE, FIT_BY_DEFAULT, MAX_FONT_SIZE, MIN_FONT_SIZE, fitNote, sizeLabel } from '@/terminal/defaults';
import { TERMINAL_HTML } from '@/terminal/terminal-html.generated';
import { chrome, colorScheme, colors, fixed, spacing } from '@/theme';
import { ON_COMPUTER, SCREEN } from '@/shell/words';
import { buildSearchRegExp } from '@axiboard/shared/text-search';

// react-native-webview types its class as WebView<P = undefined>, which makes
// every prop `never`; give it the shape it actually has.
type WebViewHandle = { injectJavaScript(script: string): void };
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });

/** A toolbar narrower than this leaves out the terminal's size. */
const NARROW = 440;

// The find's marks in the page: the desktop's colours, in the theme's terms when the terminal takes the theme's.
const FIND_COLORS = terminalLook ? { match: paint(fixed.terminalMatch, 'backgroundColor'), active: paint(fixed.terminalActiveMatch, 'backgroundColor') } : { match: fixed.terminalMatch, active: fixed.terminalActiveMatch };

/**
 * A live terminal for one session: xterm.js in a WebView, fed by the
 * desktop's terminal-reset / terminal-data / terminal-size events. It opens
 * at the computer's size and scrolls sideways. "Fit to phone" gives the PTY
 * the phone's size instead, which resizes the computer's terminal too, so it
 * is off on every visit and undone when the screen closes, the chat comes in
 * front, the app goes to the background (not for a photo or file picker: app-active.ts)
 * or the connection drops. It also goes off when the computer takes its size back.
 *
 * A spinner covers it until the replay is drawn. The page comes a frame
 * after the spinner, so the tap that opened the terminal shows at once.
 * `visible` false keeps it loading and attached out of sight (the session's
 * chat in front of it) and takes the focus away from it.
 *
 * A tap on a file's path opens the file, a relative one from the session's
 * folder `cwd` (or found by its name in the project's folders).
 *
 * The toolbar's search button (or `findOpen`, with `onFindOpen` told of each
 * change) shows the find bar: Match Case, Whole Word and Regex, the count,
 * the previous and next match, which the page brings into view.
 *
 * Without a connection the terminal stays as it was, so a line above it says
 * what the connection is doing; `underBanner`: the screen around it says it.
 *
 * In a split (`onPaneKey`) a click says which pane has the keyboard, and Cmd or Ctrl with Alt and an arrow moves it.
 *
 * `card` is a card of the Session Overview page: no toolbar, and the text as
 * large as lets the computer's columns fit the card's width.
 */
export function TerminalView({
  sessionId,
  onInput,
  visible = true,
  cwd,
  findOpen,
  onFindOpen,
  card = false,
  underBanner = false,
  focused = false,
  onFocused,
  onPaneKey,
  bare = false,
}: {
  sessionId: string;
  onInput?: (send: (data: string) => void) => void;
  visible?: boolean;
  cwd?: string;
  findOpen?: boolean;
  onFindOpen?: (open: boolean) => void;
  card?: boolean;
  underBanner?: boolean;
  /** In a split: the pane with the keyboard, what hears a click in it and the keys that move to another, and no toolbar. */
  focused?: boolean;
  onFocused?: () => void;
  onPaneKey?: (key: string) => void;
  bare?: boolean;
}) {
  const webRef = useRef<WebViewHandle>(null);
  const ready = useRef(false);
  const pending = useRef<string[]>([]);
  const lastSeq = useRef<number | null>(null);
  const idRef = useRef(sessionId);
  const fitRef = useRef(FIT_BY_DEFAULT);
  const online = useConnection((s) => s.status.state === 'online');
  const computer = useConnection((s) => s.desktop?.name);
  const appActive = useAppActive();
  const layout = useLayoutClass();
  // On a phone the toolbar gives its height to the terminal while typing.
  const keyboardOpen = useKeyboardState((state) => state.isVisible);
  const compact = keyboardOpen && layout !== 'expanded';
  const [fitToPhone, setFitToPhone] = useState(FIT_BY_DEFAULT);
  const [fontSize, setFontSize] = useState(DEFAULT_FONT_SIZE);
  const [size, setSize] = useState({ cols: 0, rows: 0, width: 0 });
  const [viewWidth, setViewWidth] = useState(0);
  const [error, setError] = useState('');
  const [page, setPage] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [ownFind, setOwnFind] = useState(false);
  const finding = (findOpen ?? ownFind) && visible;
  const setFinding = onFindOpen ?? setOwnFind;
  const [found, setFound] = useState<FindResult | null>(null);
  const canAsk = useCanAsk();
  const files = useFileOpener(cwd);
  const openFile = files.can ? files.open : null;
  // Attached while open and connected, in front or not.
  const attached = online && appActive;
  const background = { backgroundColor: terminalLook?.background ?? fixed.terminal };
  const themeScript = useRef('');

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => setPage(true), 0);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, []);

  const run = useCallback((js: string) => {
    if (ready.current) webRef.current?.injectJavaScript(`${js};true;`);
    else pending.current.push(js);
  }, []);

  const send = useCallback((data: string) => {
    void typeIn(idRef.current, data);
  }, []);

  const [fit] = useState(createFitWatch);
  // The computer took its size back: the switch goes off and the page follows the computer's width again. Nothing is
  // asked of the computer, whose terminal has the size it wants.
  const takenBack = useCallback(() => {
    fitRef.current = false;
    setFitToPhone(false);
    run('ax.unfit()');
  }, [run]);

  useEffect(() => {
    onInput?.(send);
  }, [onInput, send]);

  // What the find bar searches: the page's xterm. A pattern that is not one is said here, not sent.
  const findTarget = useMemo<{ current: FindTarget }>(
    () => ({
      current: {
        find(query: string, options: FindOptions) {
          if (!query) {
            run('ax.clearFind()');
            setFound(null);
            return;
          }
          try {
            buildSearchRegExp({ query, ...options });
          } catch (err) {
            run('ax.clearFind()');
            setFound({ count: 0, current: 0, limited: false, error: (err as Error).message });
            return;
          }
          const flags = { isRegex: options.isRegex, matchCase: options.matchCase, wholeWord: options.wholeWord };
          run(`ax.find(${JSON.stringify(query)}, ${JSON.stringify(flags)}, ${JSON.stringify(FIND_COLORS)})`);
        },
        findNext(direction: 1 | -1) {
          run(`ax.findNext(${direction})`);
        },
        clearFind() {
          run('ax.clearFind()');
          setFound(null);
        },
      },
    }),
    [run],
  );

  // The theme goes to the page before anything is drawn in it; nothing is sent for the page's own colours.
  useEffect(() => {
    if (!terminalLook) return;
    const contrast = colorScheme === 'light' || chrome.highContrast ? 4.5 : 1;
    themeScript.current = `ax.theme(${JSON.stringify(terminalLook)}, ${contrast});true;`;
    if (ready.current) webRef.current?.injectJavaScript(themeScript.current);
  }, []);

  // Paste, Copy and Select All from the key bar.
  useEffect(
    () =>
      onTerminalCommand((id, command) => {
        if (id !== sessionId && id !== idRef.current) return;
        if (command.type === 'paste') run(`ax.paste(${JSON.stringify(command.text)})`);
        else if (command.type === 'copy') run('ax.copy()');
        else run('ax.selectAll()');
      }),
    [run, sessionId],
  );

  // Output for this session. The id can change once (a fork, a Codex
  // session getting its real id); follow it.
  useEffect(
    () =>
      onDesktopEvent((event, args) => {
        if ((event === 'session-detected' || event === 'session-forked') && args[0] === idRef.current) {
          idRef.current = args[1];
          return;
        }
        if (args[0] !== idRef.current) return;
        if (event === 'terminal-reset') {
          const [, data, seq, meta] = args;
          lastSeq.current = seq;
          if (fit.sized(meta?.cols, meta?.rows)) takenBack();
          run(`ax.reset(${JSON.stringify(data)}, ${meta?.cols || 0}, ${meta?.rows || 0})`);
        } else if (event === 'terminal-data') {
          lastSeq.current = args[2];
          run(`ax.write(${JSON.stringify(args[1])})`);
        } else if (event === 'terminal-size') {
          if (fit.sized(args[1], args[2])) takenBack();
          run(`ax.resize(${args[1]}, ${args[2]})`);
        } else if (event === 'terminal-overflow') {
          // Too far behind: start again from a fresh replay.
          lastSeq.current = null;
          request('attach-terminal', [idRef.current]).catch(() => {});
        }
      }),
    [run, fit, takenBack],
  );

  // Detached (background, offline): the computer has its own size back, so
  // the switch goes off too. The PTY's size changed while nothing was
  // listening, so the next attach starts from a replay, which carries it.
  useEffect(() => {
    if (attached || !fitRef.current) return;
    fitRef.current = false;
    fit.forget();
    setFitToPhone(false);
    run('ax.unfit()');
    lastSeq.current = null;
  }, [attached, run, fit]);

  // Attach while open, in front and online; again after every reconnect,
  // from where it left off. Leaving detaches, which also gives the desktop
  // its size back.
  useEffect(() => {
    if (!attached) return;
    let cancelled = false;
    attachTerminal(idRef, lastSeq.current)
      .then(() => {
        if (cancelled) return;
        setError('');
        if (fitRef.current) run('ax.measure()');
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
      detachTerminal(idRef, fitRef.current);
    };
  }, [attached, run]);

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      let message: any;
      try {
        message = JSON.parse(event.nativeEvent.data);
      } catch {
        return;
      }
      if (message.type === 'ready') {
        ready.current = true;
        if (themeScript.current) webRef.current?.injectJavaScript(themeScript.current);
        for (const js of pending.current.splice(0)) webRef.current?.injectJavaScript(`${js};true;`);
      } else if (message.type === 'find') {
        setFound({ count: message.count || 0, current: message.current || 0, limited: !!message.limited });
      } else if (message.type === 'loaded') {
        setLoaded(true);
      } else if (message.type === 'focus') {
        onFocused?.();
      } else if (message.type === 'pane') {
        onPaneKey?.(message.key);
      } else if (message.type === 'input') {
        send(message.data);
      } else if (message.type === 'copy') {
        if (message.text) Clipboard.setStringAsync(message.text).catch(() => {});
      } else if (message.type === 'ask') {
        if (message.text) askAbout({ sessionId: idRef.current, selection: message.text });
        else Alert.alert('Select text in the terminal first.');
      } else if (message.type === 'size') {
        setSize({ cols: message.cols || 0, rows: message.rows || 0, width: message.width || 0 });
      } else if (message.type === 'measure' && fitRef.current && message.cols && message.rows) {
        fit.ask(idRef.current, message.cols, message.rows);
      } else if (message.type === 'file' && typeof message.reference === 'string') {
        // The tap did not focus the terminal: it does now, unless a file opens.
        const focus = () => webRef.current?.injectJavaScript('ax.focus();true;');
        if (!openFile) focus();
        else
          openFile(message.reference, undefined, { quiet: true }).then((opened) => {
            if (!opened) focus();
          }, focus);
      }
    },
    [send, openFile, fit, onFocused, onPaneKey],
  );

  const setFit = useCallback(
    (next: boolean) => {
      if (next === fitRef.current) return;
      fitRef.current = next;
      setFitToPhone(next);
      if (next) {
        run('ax.measure()');
      } else {
        fit.forget();
        run('ax.unfit()');
        request('unfit-terminal', [idRef.current])
          .then((own) => {
            if (own) run(`ax.resize(${own.cols}, ${own.rows})`);
          })
          .catch(() => {});
      }
    },
    [run, fit],
  );

  const changeFont = (delta: number) => {
    const next = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, fontSize + delta));
    setFontSize(next);
    run(`ax.fontSize(${next})`);
    if (fitRef.current) run('ax.measure()');
  };

  // Behind the chat it stays attached, and only detaching gave the computer
  // its size back: Fit goes off here instead.
  useEffect(() => {
    if (visible) return;
    run('ax.blur()');
    setFit(false);
  }, [visible, run, setFit]);

  // A pane of a split takes the keyboard when it is chosen, and keeps the pane keys from the program.
  const inSplit = !!onPaneKey;
  useEffect(() => {
    if (inSplit) run('ax.paneKeys(true)');
  }, [inSplit, run]);
  useEffect(() => {
    if (focused && visible && loaded) run('ax.focus()');
  }, [focused, visible, loaded, run]);

  // A card draws the computer's columns across its own width.
  useEffect(() => {
    if (card) run(`ax.fontSize(${cardFontSize(viewWidth, size.cols, DEFAULT_FONT_SIZE)})`);
  }, [card, viewWidth, size.cols, run]);

  const onLayout = (event: LayoutChangeEvent) => setViewWidth(event.nativeEvent.layout.width);
  // A tablet wide enough for the computer's terminal has nothing to fit.
  const roomy = layout === 'expanded' && !fitToPhone && size.width > 0 && viewWidth > 0 && size.width <= viewWidth;

  return (
    <View style={styles.container}>
      {/* A computer's windows say it themselves: the status bar, and the banner of a window of its own. */}
      {card || underBanner || ON_COMPUTER ? null : <ConnectionBanner />}
      {compact || card || bare ? null : (
        <View style={styles.toolbar}>
          {roomy ? (
            <Text style={styles.caption} numberOfLines={1}>
              Shows the computer&apos;s terminal at its own size
            </Text>
          ) : (
            <Pressable onPress={() => setFit(!fitToPhone)} style={styles.fit} accessibilityRole="switch" accessibilityState={{ checked: fitToPhone }} accessibilityLabel="Fit to phone">
              {/* The row takes the tap (44pt high); the switch only shows the state. */}
              <View pointerEvents="none">
                <Switch value={fitToPhone} trackColor={{ false: colors.raised, true: colors.accent }} thumbColor={Platform.OS === 'android' ? colors.text : undefined} ios_backgroundColor={colors.raised} style={styles.switch} importantForAccessibility="no" />
              </View>
              <Text style={styles.fitText}>Fit to {SCREEN}</Text>
            </Pressable>
          )}
          <View style={styles.flex} />
          {/* A narrow screen has no room for both the size and Ask. */}
          {canAsk && viewWidth < NARROW ? null : <Text style={styles.size}>{sizeLabel(size.cols, size.rows)}</Text>}
          {canAsk ? (
            <Pressable onPress={() => run('ax.ask()')} style={({ pressed }) => [styles.tool, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Ask an agent about the selection">
              <Ionicons name="chatbubble-ellipses-outline" size={18} color={colors.textDim} />
            </Pressable>
          ) : null}
          <Pressable onPress={() => setFinding(!finding)} style={({ pressed }) => [styles.tool, (pressed || finding) && styles.pressed]} accessibilityRole="button" accessibilityLabel={finding ? 'Close find' : 'Find in terminal'} accessibilityState={{ expanded: finding }}>
            <Ionicons name="search-outline" size={18} color={finding ? colors.accent : colors.textDim} />
          </Pressable>
          <Pressable onPress={() => changeFont(-1)} disabled={fontSize <= MIN_FONT_SIZE} style={({ pressed }) => [styles.tool, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`Smaller text, size ${fontSize}`}>
            <Text style={[styles.toolText, fontSize <= MIN_FONT_SIZE && styles.off]}>A−</Text>
          </Pressable>
          <Pressable onPress={() => changeFont(1)} disabled={fontSize >= MAX_FONT_SIZE} style={({ pressed }) => [styles.tool, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`Larger text, size ${fontSize}`}>
            <Text style={[styles.toolText, fontSize >= MAX_FONT_SIZE && styles.off]}>A+</Text>
          </Pressable>
        </View>
      )}
      {fitToPhone && !compact ? (
        <View style={styles.note}>
          <Ionicons name="resize-outline" size={16} color={colors.attention} />
          <Text style={styles.noteText} numberOfLines={2}>
            {fitNote(computer)}
          </Text>
          <Pressable onPress={() => setFit(false)} hitSlop={8} style={styles.noteAction} accessibilityRole="button">
            <Text style={styles.noteActionText}>Turn off</Text>
          </Pressable>
        </View>
      ) : null}
      {finding ? <FindBar target={findTarget} result={found} placeholder="Find in terminal" onClose={() => setFinding(false)} /> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View style={[styles.web, background]}>
        {page ? (
          <WebView
            ref={webRef}
            source={{ html: TERMINAL_HTML }}
            originWhitelist={['*']}
            onMessage={onMessage}
            onLayout={onLayout}
            style={[styles.web, background]}
            containerStyle={[styles.web, background]}
            bounces={false}
            scrollEnabled={false}
            // Android: a touch on the terminal stays the terminal's, so a sideways
            // drag in it does not move the project page to another tab.
            nestedScrollEnabled
            keyboardDisplayRequiresUserAction={false}
            hideKeyboardAccessoryView
            allowsLinkPreview={false}
            setSupportMultipleWindows={false}
          />
        ) : null}
        {loaded || error ? null : (
          <View style={styles.loading} accessibilityLiveRegion="polite">
            <ActivityIndicator size="large" color={colors.accent} />
            <Text style={styles.loadingText}>Loading the terminal…</Text>
          </View>
        )}
      </View>
      {files.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  toolbar: { height: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  flex: { flex: 1 },
  fit: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xs },
  switch: Platform.OS === 'ios' ? { transform: [{ scale: 0.8 }] } : {},
  fitText: { color: colors.text, fontSize: 14 },
  caption: { flexShrink: 1, color: colors.textFaint, fontSize: 13, paddingHorizontal: spacing.sm },
  size: { color: colors.textFaint, fontFamily: mono, fontSize: 12, marginRight: spacing.xs },
  tool: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  pressed: { backgroundColor: colors.raised },
  toolText: { color: colors.textDim, fontSize: 15, fontWeight: '600' },
  off: { opacity: 0.35 },
  note: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, backgroundColor: 'rgba(224,160,80,0.12)', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(224,160,80,0.3)' },
  noteText: { flex: 1, color: colors.attention, fontSize: 13 },
  noteAction: { minHeight: 44, justifyContent: 'center' },
  noteActionText: { color: colors.attention, fontSize: 14, fontWeight: '700' },
  error: { color: colors.attention, fontSize: 13, paddingHorizontal: spacing.lg, paddingVertical: spacing.xs },
  web: { flex: 1 },
  loading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl, backgroundColor: colors.background },
  loadingText: { color: colors.textDim, fontSize: 14 },
});
