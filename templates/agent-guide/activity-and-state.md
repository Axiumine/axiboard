# Activity and the state of Axiboard

- `read_axiboard` says how Axiboard is now, in the parts you ask for: `me` (your limits), `screen`, `overview`, `waiting`, `notifications`, `resources`, `quota`, `clis` (models and efforts), `schedules`. It changes nothing. In `overview`, `waiting` counts the sessions that wait for the user, `awaiting` those that wait for something else and go on by themselves.
- `read_activity` gives numbers of what the agents did: tools and how often they failed, commands that come back, sizes of outputs, tokens and cost, and signals. Signals are counts, not verdicts.

The user sees the same in a project's Activity tab, with a button that starts a review of recent sessions. Only the user can schedule a review.
