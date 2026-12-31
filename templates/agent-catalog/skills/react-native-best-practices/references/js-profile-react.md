---
title: Profile React Performance
impact: MEDIUM
tags: profiling, devtools, re-renders, flamegraph
---

# Skill: Profile React Performance

Identify unnecessary re-renders and performance bottlenecks in React Native apps using the React Native DevTools Profiler.

## Quick Start

Open React Native DevTools from Metro (`j`) or the Dev Menu, go to the Profiler tab, record the exact flow under review, stop, and read the commit timeline, the re-render reasons and the heaviest commit. Ask the user to do the recording if you cannot drive the app.

## When to Use

- App feels sluggish or janky during interactions
- Need to identify which components re-render unnecessarily
- Investigating slow list scrolling or form inputs
- Before applying memoization or state management changes

## Prerequisites

- React Native DevTools connected to the app
- App running in development mode
- React DevTools version compatible with the app's React and React Native versions
- For release-build profiling, an inspector wired into the app (see Release Builds)

> Record concrete commit times, render counts, and component names.

## Terminal Profiling with agent-device (optional)

Only if the `agent-device` CLI is already installed, or the user agrees to install it. It gives the same data as text:

```bash
agent-device react-devtools status        # if the helper is not running: agent-device react-devtools start
agent-device react-devtools wait --connected
agent-device react-devtools profile start
# drive the exact interaction under review
agent-device react-devtools profile stop
agent-device react-devtools profile slow --limit 5
agent-device react-devtools profile rerenders --limit 5
agent-device react-devtools profile timeline --limit 20
agent-device react-devtools profile report @c5   # a ref printed above; @c5 is an example
agent-device react-devtools get component @c5
```

## Release Builds

React Native release builds do not expose the same profiling path by default. To profile a release app, an inspector has to be wired in; `@callstack/inspector` is one option. It adds a dependency and changes the entry point and Metro config, so ask first and remove it afterwards:

```bash
npm install @callstack/inspector
npx inspector start
```

Import `@callstack/inspector` as the first module in the app entrypoint, wrap Metro config with `withInspector(config, true)`, then build and run the app in release mode. For Expo, use a release build from prebuild/dev-client flow; Expo Go is not a release-build profiling target.

## Profile JavaScript CPU

For non-React CPU issues, use a CPU profiler (React Native DevTools, Xcode Instruments, Android Studio) instead of React render profiling.

## Interpreting Results

| Symptom | Likely Cause | Solution |
|---------|--------------|----------|
| Many yellow components | Cascading re-renders | Add memoization or use React Compiler |
| "Props changed" on callbacks | Inline functions recreated | Use `useCallback` |
| "Parent component rendered" | State too high in tree | Move state down or use atomic state |
| Long JS thread block | Heavy computation | Move to background or use `useDeferredValue` |

Only propose callback or dependency-array changes when the profiler or a reproducible bug shows they matter. Do not infer stale closures from a snippet alone.

## Common Pitfalls

- **Using one build type for every question**: Profile in development to identify render causes, commit patterns, and expensive components. Validate timing-sensitive FPS/CPU improvements in production or release-like builds.
- **Not using production builds**: Some issues only appear with minified code
- **Ignoring "Why did this render?"**: This tells you exactly what to fix
- **Using component tree depth or count as the main baseline**: These are secondary context, not the core performance signal

## Related Skills

- [js-react-compiler.md](./js-react-compiler.md) - Automatic memoization
- [js-atomic-state.md](./js-atomic-state.md) - Reduce re-renders with Jotai/Zustand
- [js-bottomsheet.md](./js-bottomsheet.md) - Profile bottom sheet callback-driven re-renders
- [js-measure-fps.md](./js-measure-fps.md) - Quantify frame rate impact
