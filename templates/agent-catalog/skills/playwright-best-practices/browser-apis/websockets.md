# WebSocket & Real-Time Testing

## Table of Contents

1. [WebSocket Basics](#websocket-basics)
2. [Mocking WebSocket Messages](#mocking-websocket-messages)
3. [Server-Sent Events](#server-sent-events)
4. [Reconnection Testing](#reconnection-testing)
5. [Anti-Patterns to Avoid](#anti-patterns-to-avoid)
6. [Related References](#related-references)

## WebSocket Basics

### Wait for WebSocket Connection

```typescript
test("chat connects via websocket", async ({ page }) => {
  // Listen for WebSocket connection
  const wsPromise = page.waitForEvent("websocket");

  await page.goto("/chat");

  const ws = await wsPromise;
  expect(ws.url()).toContain("/ws/chat");

  // Wait for connection to be established
  await ws.waitForEvent("framesent");
});
```

### Monitor WebSocket Messages

```typescript
test("receives real-time updates", async ({ page }) => {
  const messages: string[] = [];

  // Set up listener before navigation
  page.on("websocket", (ws) => {
    ws.on("framereceived", (frame) => {
      messages.push(frame.payload as string);
    });
  });

  await page.goto("/dashboard");

  // Wait for some messages
  await expect.poll(() => messages.length).toBeGreaterThan(0);

  // Verify message format
  const data = JSON.parse(messages[0]);
  expect(data).toHaveProperty("type");
});
```

### Capture Sent Messages

```typescript
test("sends correct message format", async ({ page }) => {
  const sentMessages: string[] = [];

  page.on("websocket", (ws) => {
    ws.on("framesent", (frame) => {
      sentMessages.push(frame.payload as string);
    });
  });

  await page.goto("/chat");
  await page.getByLabel("Message").fill("Hello!");
  await page.getByRole("button", { name: "Send" }).click();

  // Verify sent message
  await expect.poll(() => sentMessages.length).toBeGreaterThan(0);

  const sent = JSON.parse(sentMessages[sentMessages.length - 1]);
  expect(sent).toEqual({
    type: "message",
    content: "Hello!",
  });
});
```

## Mocking WebSocket Messages

### Mock WebSocket with Route Handler

```typescript
test("mock websocket entirely", async ({ page }) => {
  // Register before the app creates the socket. HTTP route() does not route
  // WebSocket frames; routeWebSocket() is available since Playwright 1.48.
  await page.routeWebSocket("**/ws/**", (ws) => {
    ws.onMessage((message) => {
      if (message === "ping") ws.send("pong");
    });
  });

  await page.goto("/chat");
});
```

### WebSocket Mock Fixture

```typescript
// fixtures/websocket.fixture.ts
import { test as base, type WebSocketRoute } from "@playwright/test";

type WsMessage = { type: string; [key: string]: any };

type WebSocketFixtures = {
  mockWebSocket: {
    injectMessage: (message: WsMessage) => Promise<void>;
    getSentMessages: () => Promise<WsMessage[]>;
  };
};

export const test = base.extend<WebSocketFixtures>({
  mockWebSocket: async ({ page }, use) => {
    const sentMessages: WsMessage[] = [];

    // This example app opens one JSON chat socket per page.
    let resolveSocket!: (socket: WebSocketRoute) => void;
    const connected = new Promise<WebSocketRoute>((resolve) => {
      resolveSocket = resolve;
    });
    await page.routeWebSocket("**/ws/**", (socket) => {
      socket.onMessage((data) => sentMessages.push(JSON.parse(data.toString())));
      resolveSocket(socket);
    });

    await use({
      injectMessage: async (message) => {
        const socket = await connected;
        socket.send(JSON.stringify(message));
      },
      getSentMessages: async () => sentMessages,
    });
  },
});

// Usage
test("chat with mocked websocket", async ({ page, mockWebSocket }) => {
  await page.goto("/chat");

  // Inject incoming message
  await mockWebSocket.injectMessage({
    type: "message",
    from: "Bob",
    content: "Hi!",
  });

  await expect(page.getByText("Bob: Hi!")).toBeVisible();

  // Send a reply
  await page.getByLabel("Message").fill("Hello Bob!");
  await page.getByRole("button", { name: "Send" }).click();

  // Verify sent message
  const sent = await mockWebSocket.getSentMessages();
  expect(sent).toContainEqual(
    expect.objectContaining({ content: "Hello Bob!" }),
  );
});
```

## Server-Sent Events

`route.fulfill` sends the whole body and closes the response, so `EventSource` will reconnect: these mocks check rendering, not a long-lived stream.

### Test SSE Updates

```typescript
test("receives SSE updates", async ({ page }) => {
  // Mock SSE endpoint
  await page.route("**/api/events", (route) => {
    route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      },
      body: `data: {"type":"update","value":42}\n\n`,
    });
  });

  await page.goto("/live-data");

  await expect(page.getByTestId("value")).toHaveText("42");
});
```

### Simulate Multiple SSE Events

```typescript
test("handles multiple SSE events", async ({ page }) => {
  await page.route("**/api/events", async (route) => {
    const encoder = new TextEncoder();
    const events = [
      `data: {"count":1}\n\n`,
      `data: {"count":2}\n\n`,
      `data: {"count":3}\n\n`,
    ];

    route.fulfill({
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
      body: events.join(""),
    });
  });

  await page.goto("/counter");

  // Should receive all events
  await expect(page.getByTestId("count")).toHaveText("3");
});
```

## Reconnection Testing

Close the socket from the route: the client sees a real close, without reaching into the page. `context.setOffline()` does not necessarily drop a socket that is already open.

```typescript
import { test, expect, type WebSocketRoute } from "@playwright/test";

test("reconnects after connection loss", async ({ page }) => {
  const sockets: WebSocketRoute[] = [];
  await page.routeWebSocket("**/ws/**", (ws) => {
    sockets.push(ws);
  });

  await page.goto("/chat");
  await expect.poll(() => sockets.length).toBe(1);

  await sockets[0].close();
  await expect(page.getByText("Reconnecting...")).toBeVisible();

  // The client opens a new socket, which the same route answers
  await expect.poll(() => sockets.length).toBe(2);
  await expect(page.getByText("Connected")).toBeVisible();
});
```

## Anti-Patterns to Avoid

| Anti-Pattern                          | Problem                       | Solution                           |
| ------------------------------------- | ----------------------------- | ---------------------------------- |
| Not waiting for WebSocket ready       | Messages sent too early       | Wait for the socket or for the UI that shows it is connected |
| Only mocking the server               | Server and protocol untested  | Mock for client states; also run some tests against a local server |
| Ignoring connection state             | Tests pass but feature broken | Test connected/disconnected states |
| No cleanup of listeners               | Memory leaks in tests         | Clean up event listeners           |

## Related References

- **Network**: See [network-advanced.md](../advanced/network-advanced.md) for HTTP mocking patterns
- **Assertions**: See [assertions-waiting.md](../core/assertions-waiting.md) for polling patterns
- **Multi-User**: See [multi-user.md](../advanced/multi-user.md) for real-time collaboration testing with multiple users
