# Agents

An agent is a role the user set up: instructions, a CLI and model, memory, skills, permissions and which parts of Axiboard it may use. They are in the Agents tab, in two lists: Used, those that have worked, and Catalog, the ready agents that come with Axiboard and those of the user that have not worked yet. A ready agent has no memory until its first session or question.

- `list_agents` gives those a session may call. With `search` it also finds ready agents of the catalog, by name, role or area; `ask_agent` and `start_session` take them as the others, and calling one makes it the user's.
- `ask_agent` asks one a question and gets its answer. It has no tool and no file: it sees only what you pass.
- `start_session` with `agent` gives one a task.
- `update_agent` makes an agent, or changes its name, role or instructions, after the user's yes at the computer to the whole text. It never changes permissions, accounts, tools or CLI. For an agent that has trial cases, new instructions are not applied: they wait on its Instructions tab until the user accepts them.
- In an agent's session, `agent_memory` and `agent_skills` read what it knows and can propose changes, which the user accepts or not.

To change which agent a conversation has, start a new session.
