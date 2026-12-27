// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const React = require('react');
const { act } = require('react');
const { afterEach, beforeEach, describe, expect, it, jest } = require('@jest/globals');
const { createRoot } = require('test-renderer');

// The imperative `router` of Expo Router is bound by the navigation container that is on screen. On Android, Back at the first screen
// finishes the activity, and the app opened again at once (from the launcher, a notification, a link) draws its new container while the
// old one is still being taken away: the old one's cleanup used to unbind the router the new one had just bound, and every
// router.push of the new screen, such as a tap on a project, threw "The imperative router is unavailable before the first render has
// finished" and closed the app. patches/expo-router+*.patch keeps the binding of the container that is still there.

const { ImperativeRoutingQueueBridge } = require('expo-router/build/global-state/routingQueueContext');
const { router } = require('expo-router/build/global-state/router');

const bridge = (enqueue) => React.createElement(ImperativeRoutingQueueBridge, { enqueue, setTransitionMode: () => {} });

describe('the imperative router', () => {
  // Expo Router says in development that two containers share the router: that is what these tests do on purpose.
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('stays bound to the container on screen when the one it replaced is taken away after it', async () => {
    const enqueueOld = jest.fn();
    const enqueueNew = jest.fn();
    const old = createRoot();
    const current = createRoot();
    await act(async () => {
      old.render(bridge(enqueueOld));
    });
    await act(async () => {
      current.render(bridge(enqueueNew));
    });
    await act(async () => {
      old.unmount();
    });
    expect(() => router.push('/project/1')).not.toThrow();
    expect(enqueueNew).toHaveBeenCalledTimes(1);
    expect(enqueueOld).not.toHaveBeenCalled();
  });

  it('is unbound again when the container on screen is taken away and none is left', async () => {
    const only = createRoot();
    await act(async () => {
      only.render(bridge(jest.fn()));
    });
    await act(async () => {
      only.unmount();
    });
    expect(() => router.push('/project/1')).toThrow('imperative router is unavailable');
  });
});
