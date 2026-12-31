# Scheduled tasks

A scheduled task starts a session with a prompt at a time. The user makes them from a project's right-click menu or its Schedules button.

- `schedule_task` makes one that starts once, at a date and time within a year. Nothing starts now.
- `update_schedules` makes, changes, turns on or off and runs repeating tasks. All but `disable` ask the user first.
- `read_axiboard` with the part `schedules` lists them.
- A task runs with the settings of its folder. The prompt is sent as text, so commands such as `/review` are not run.
- `agent` makes the task run as one of the user's agents. A task whose prompt or agent a session chose runs with the folder's permissions, or with the agent's where they are stricter.
- A session whose use of Axiboard is limited can plan a task only with `agent`: the task keeps the limit.

A repeating task can also wait for news (new commits, failed checks, pull requests): the user sets that in the task's dialog.
