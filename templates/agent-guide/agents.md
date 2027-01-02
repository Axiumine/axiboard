# Agents

An agent is a role the user set up: instructions, a CLI and model, memory, skills, permissions and which parts of Axiboard it may use. They are in the Agents tab, in two lists: Used, those that have worked, and Catalog, the ready agents that come with Axiboard and those of the user that have not worked yet. A ready agent has no memory until its first session or question.

- `list_agents` gives those a session may call: the user's, and the ready ones of the catalog by area. With `area` or `search` it says what each ready one is for. `ask_agent`, `agent_brief` and `start_session` take them all, and calling a ready one makes it the user's.
- A squad is a group of agents with a way of working. `list_agents` gives the squads too, and with `squad` the members, their parts and how to start each: you lead it. A member that is a squad gets a session that leads it. Say how many sessions it may start before you propose one.
- The user names one with `@` and its name. When the user asks for an agent and names none, propose two or three and wait for the choice.
- `ask_agent` asks one a question and gets its answer. It has no tool and no file: it sees only what you pass.
- `agent_brief` gives its text for a subagent of your own CLI, for short work. The subagent keeps your permissions, so an agent with limits of its own is refused.
- `start_session` with `agent` gives one a task.
- `update_agent` makes an agent, or changes its name, role or instructions, after the user's yes to the whole text, at the computer or on a paired phone. It never changes permissions, accounts, tools or CLI. For an agent that has trial cases, new instructions are not applied: they wait on its Instructions tab until the user accepts them.
- In an agent's session, `agent_memory` and `agent_skills` read what it knows and can propose changes, which the user accepts or not.
- The user makes and changes squads, says which agents sessions may call, and exports or imports both as JSON in Settings, Agents & Squads. No tool of yours changes a squad.
- A `.axiboard-team` folder in a repository has agents and squads that people share. Its files are proposals: the user imports them in the same page, and approves each agent. No tool of yours does, and a change you make there changes no agent.

To change which agent a conversation has, start a new session.
