---
name: playwright-best-practices
description: "Writing, reviewing and debugging Playwright tests in TypeScript: locators, web-first assertions and waiting, fixtures, page objects, configuration, authentication state, network mocking, flaky test diagnosis, multi-user, WebSocket and offline testing, clock mocking, mobile emulation, canvas and WebGL, visual regression, accessibility checks and GitHub Actions. Use when writing or fixing end-to-end browser tests with Playwright, when a test is flaky or times out, or when setting up Playwright in CI."
---

# Playwright Best Practices

This skill provides guidance for Playwright test development in TypeScript, from writing new tests to debugging flaky ones. Read the reference file for the task at hand; paths are relative to the folder of this SKILL.md.

## Ground Rules

- If Playwright, a browser build or a package is missing, say so and ask before installing it.
- Run tests against a local or test environment. Ask the user before running anything against a shared or live system.
- Do not weaken a test, raise timeouts or update screenshot baselines just to make it pass.
- Keep credentials in environment variables; traces, HAR files and storage state can hold tokens.
- On the user's own computer keep workers limited (for example `--workers=4`).

## Activity-Based Reference Guide

| Activity | Reference Files |
| --- | --- |
| Choosing locators | [locators.md](core/locators.md) |
| Assertions and waiting | [assertions-waiting.md](core/assertions-waiting.md) |
| Fixtures, hooks, test data | [fixtures-hooks.md](core/fixtures-hooks.md) |
| Page objects | [page-object-model.md](core/page-object-model.md) |
| Configuration, projects, timeouts | [configuration.md](core/configuration.md) |
| Login and authentication state | [authentication.md](advanced/authentication.md) |
| Mocking the network, HAR, slow network | [network-advanced.md](advanced/network-advanced.md) |
| Flaky tests | [flaky-tests.md](debugging/flaky-tests.md) |
| Debugging a failing test | [debugging.md](debugging/debugging.md) |
| Several users at once, collaboration | [multi-user.md](advanced/multi-user.md) |
| WebSockets, SSE, reconnection | [websockets.md](browser-apis/websockets.md) |
| Service workers, offline apps | [service-workers.md](browser-apis/service-workers.md) |
| Dates, timers, timezones | [clock-mocking.md](advanced/clock-mocking.md) |
| Mobile, touch, viewports | [mobile-testing.md](advanced/mobile-testing.md) |
| Canvas, WebGL, browser games | [canvas-webgl.md](testing-patterns/canvas-webgl.md) |
| Visual regression | [visual-regression.md](testing-patterns/visual-regression.md) |
| Accessibility | [accessibility.md](testing-patterns/accessibility.md) |
| CI on GitHub Actions, sharding | [github-actions.md](infrastructure-ci-cd/github-actions.md) |

## Test Validation Loop

After writing or modifying tests:

1. Run them: `npx playwright test <files> --reporter=list`
2. If a test fails, read the error and the trace (`npx playwright show-trace`), then fix locators, waits or assertions. If the application is wrong, report it instead of changing the test.
3. Verify stability: `npx playwright test <files> --repeat-each=10`
4. Say what was run and what it showed.
