# Sessions and projects

A project has a folder of its own and attached folders. Its sessions start in the project folder, unless the project or a track says otherwise.

- `list_projects` gives the projects, their folders and tracks. `list_sessions` gives your squad, or with `scope: "project"` every session of your project.
- `start_session` starts one with a prompt. Say all it needs in the prompt: the goal, the files, how to check the result, whom to report to. It sees nothing of your conversation.
- It runs in your project and folder unless you name others. `worktree` gives it a git worktree of its own.
- `resume` goes on with an old session, `forkFrom` branches off it.
- `wait_for_sessions` waits for up to 10 sessions of your squad, 9.5 minutes at most. `stop_session` stops one you started. `wait_until` asks to be woken at a time or when something happens, then you end your turn.
- If you did not get the answer of `start_session`, call `list_sessions` before you try again.

The user limits how many sessions a session may start, how deep and how many at once, in Settings, CLIs & sessions. Sessions can be turned off for a folder.
