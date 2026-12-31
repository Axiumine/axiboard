---
name: screen-reader-testing
description: "Test web applications with screen readers including VoiceOver, NVDA, and JAWS. Use when validating screen reader compatibility, debugging accessibility issues, or ensuring assistive technology support."
---

# Screen Reader Testing

Practical guide to testing web applications with screen readers for comprehensive accessibility validation.

## When to Use This Skill

- Validating screen reader compatibility
- Testing ARIA implementations
- Debugging assistive technology issues
- Verifying form accessibility
- Testing dynamic content announcements
- Ensuring navigation accessibility

## Core Concepts

### 1. Major Screen Readers

| Screen Reader | Platform  | Browser        |
| ------------- | --------- | -------------- |
| **VoiceOver** | macOS/iOS | Safari         |
| **NVDA**      | Windows   | Firefox/Chrome |
| **JAWS**      | Windows   | Chrome/Edge    |
| **TalkBack**  | Android   | Chrome         |
| **Narrator**  | Windows   | Edge           |

### 2. Testing Priority

```
Minimum Coverage:
1. NVDA + Firefox (Windows)
2. VoiceOver + Safari (macOS)
3. VoiceOver + Safari (iOS)

Comprehensive Coverage:
+ JAWS + Chrome (Windows)
+ TalkBack + Chrome (Android)
+ Narrator + Edge (Windows)
```

### 3. Screen Reader Modes

| Mode               | Purpose                | When Used         |
| ------------------ | ---------------------- | ----------------- |
| **Browse/Virtual** | Read content           | Default reading   |
| **Focus/Forms**    | Interact with controls | Filling forms     |
| **Application**    | Custom widgets         | ARIA applications |

Before testing on macOS, read [VoiceOver setup, commands, and checklists](references/voiceover.md).

For the required iOS Safari coverage, read [VoiceOver touch setup and gestures](references/voiceover-ios.md).

Before testing with NVDA, read [NVDA setup, modes, commands, and test scripts](references/nvda.md).

Before testing with JAWS or TalkBack, read [platform setup and commands](references/jaws-talkback.md).

## Common Test Scenarios

### 1. Modal Dialog

Use the keyboard to open the dialog. Check that focus lands on the heading
and the screen reader announces the dialog name. The heading accepts focus
on open but stays out of the Tab order.

```html
<button id="open-dialog" type="button">Delete item</button>
<dialog
  id="confirm-delete"
  aria-labelledby="dialog-title"
  aria-describedby="dialog-desc"
>
  <h2 id="dialog-title" tabindex="-1" autofocus>Confirm Delete</h2>
  <p id="dialog-desc">This action cannot be undone.</p>
  <form method="dialog">
    <button value="cancel">Cancel</button>
    <button value="delete">Delete</button>
  </form>
</dialog>

<script>
  const modal = document.getElementById("confirm-delete");
  document.getElementById("open-dialog").addEventListener("click", () => {
    modal.showModal();
  });
</script>
```

Press Tab to reach Cancel, then Delete. Check that Tab and Shift+Tab cannot
reach the page behind the dialog. Press Escape to dismiss it and verify
that focus returns to the button that opened it.

### 2. Live Regions

Status messages (`role="status"`) are polite: announced after the current speech. Alerts (`role="alert"`) are assertive: they interrupt it. A log announces additions, not removals.

```html
<div role="status" aria-live="polite" aria-atomic="true"></div>

<div role="alert" aria-live="assertive"></div>

<div
  role="progressbar"
  aria-valuenow="75"
  aria-valuemin="0"
  aria-valuemax="100"
  aria-label="Upload progress"
></div>

<div role="log" aria-live="polite" aria-relevant="additions"></div>
```

### 3. Tab Interface

```html
<div role="tablist" aria-label="Product information">
  <button role="tab" id="tab-1" aria-selected="true" aria-controls="panel-1">
    Description
  </button>
  <button
    role="tab"
    id="tab-2"
    aria-selected="false"
    aria-controls="panel-2"
    tabindex="-1"
  >
    Reviews
  </button>
</div>

<div role="tabpanel" id="panel-1" aria-labelledby="tab-1">
  Product description content...
</div>

<div role="tabpanel" id="panel-2" aria-labelledby="tab-2" hidden>
  Reviews content...
</div>
```

```javascript
// Tab keyboard navigation
tablist.addEventListener("keydown", (e) => {
  const tabs = [...tablist.querySelectorAll('[role="tab"]')];
  const index = tabs.indexOf(document.activeElement);

  let newIndex;
  switch (e.key) {
    case "ArrowRight":
      newIndex = (index + 1) % tabs.length;
      break;
    case "ArrowLeft":
      newIndex = (index - 1 + tabs.length) % tabs.length;
      break;
    case "Home":
      newIndex = 0;
      break;
    case "End":
      newIndex = tabs.length - 1;
      break;
    default:
      return;
  }

  tabs[newIndex].focus();
  activateTab(tabs[newIndex]); // yours: updates aria-selected, tabindex and hidden
  e.preventDefault();
});
```

## Debugging Tips

```javascript
// Rough approximation of role, name and state. The browser's accessibility tree
// (DevTools, Accessibility pane) is what a screen reader actually gets.
function logAccessibleName(element) {
  const computed = window.getComputedStyle(element);
  const labelledBy = (element.getAttribute("aria-labelledby") || "")
    .split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent || "")
    .join(" ")
    .trim();
  console.log({
    role: element.getAttribute("role") || element.tagName,
    name:
      labelledBy ||
      element.getAttribute("aria-label") ||
      element.textContent,
    state: {
      expanded: element.getAttribute("aria-expanded"),
      selected: element.getAttribute("aria-selected"),
      checked: element.getAttribute("aria-checked"),
      disabled: element.disabled,
    },
    visible: computed.display !== "none" && computed.visibility !== "hidden",
  });
}
```

## Best Practices

### Do's

- **Test with actual screen readers** - Not just simulators. If you cannot run one, write the test script for the user and mark those checks not tested
- **Use semantic HTML first** - ARIA is supplemental
- **Test in browse and focus modes** - Different experiences
- **Verify focus management** - Especially for SPAs
- **Test keyboard only first** - Foundation for SR testing

### Don'ts

- **Don't assume one SR is enough** - Test multiple
- **Don't ignore mobile** - Growing user base
- **Don't test only happy path** - Test error states
- **Don't skip dynamic content** - Most common issues
- **Don't rely on visual testing** - Different experience
