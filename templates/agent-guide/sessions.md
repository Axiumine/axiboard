# Sessions and projects

A project has a folder of its own and attached folders. Its sessions start in the project folder, unless the project or a track says otherwise.

- `list_projects` gives the projects, their folders and tracks. `list_sessions` gives your squad, or with `scope: "project"` every session of your project.
- `start_session` starts one with a prompt. Say all it needs in the prompt: the goal, the files, how to check the result, whom to report to. It sees nothing of your conversation.
- It runs in your project and folder unless you name others. `worktree` gives it a git worktree of its own.
- `resume` goes on with an old session, `forkFrom` branches off it.
- `wait_for_sessions` waits for up to 10 sessions of your squad, 9.5 minutes at most. `stop_session` stops one you started. `wait_until` asks to be woken at a time or when something happens, then you end your turn.
- In `list_sessions`, `waiting` is a session that asked the user something and stops until they answer. `awaiting` is one whose turn is over and that waits for other sessions, a time, checks or a file: it goes on by itself, so do not take it for finished, and do not tell the user that it needs them. What is said of `background` tasks does not mean that the session waits for them. When `wait_for_sessions` lists one as done with a `note`, it was waiting for you in turn: its work may not be over.
- To wait for a condition of your own (a build, a deploy, a server that answers), run a command in the background that writes a file when it holds, and call `wait_until` with `for: "file"` on that file. A command left in the background does not count as a wait.
- If you did not get the answer of `start_session`, call `list_sessions` before you try again.

The user limits how many sessions a session may start, how deep and how many at once, in Settings, CLIs. Sessions can be turned off for a folder.
