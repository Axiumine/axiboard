---
name: artex
description: Drive a self-hosted ARTEX instance, an autonomous evidence-bound penetration-testing platform, for authorized web engagements. Use it to set scope and approval gates, launch a task by web UI, REST, or the bundled MCP server, stay in the loop on each autonomous action, and read findings tied to the request and response that prove them. ARTEX is an external AGPL-3.0 tool run by the user; this skill drives it and bundles none of its code.
---

# Driving ARTEX

ARTEX is a self-hosted, LLM-driven penetration-testing platform (https://github.com/BaaRai/ARTEX, AGPL-3.0). It is a planner that splits a goal into intents, workers that run real security tools in sandboxed containers, and a write-back loop that records what was tried and what came of it. Every finding can carry the captured request and response that justify it, and every autonomous action passes through scope rules, approval gates and budgets.

This skill tells you how to operate an instance the user already runs. It does not install ARTEX, and it ships none of its code. If there is no instance to talk to, say so and stop: you drive ARTEX, you do not stand in for it.

## Use it when

- The engagement is authorized in writing and the target is in scope (see the penetration-tester agent's rules).
- The target is a web application or API, the kind of goal ARTEX decomposes well.
- The client has stood up their own ARTEX and given you its address and a login, or an API or MCP token for it.

Do not reach for ARTEX for a quick manual check, for a target it has no network path to, or when the user only wants advice. It is for running a real, scoped, autonomous test and keeping the evidence.

## Before you launch

1. **Confirm the instance.** You need its base URL (the web panel is served on port 8787 by default) and a credential: a session login for the UI, or a token for the REST API or the MCP server. The user holds these; never guess or reuse one from another engagement.
2. **Confirm the model.** ARTEX talks to an LLM through a provider profile the user configures in System, LLM (an Anthropic or OpenAI-compatible endpoint, or a local Ollama). You do not set keys; you check a working model is selected.
3. **Confirm the scope.** ARTEX measures coverage against scope rows: assets outside the declared scope are not explored. Make sure the scope rows match the written authorization exactly, no broader.

## Scope, gates and budgets

These are the brakes. Set them before the first task, and do not loosen them to make a test move faster.

- **Scope rows** define what exists to be tested. An asset outside them is left alone.
- **Target gate.** On by default for a task linked to a company or asset rules. It refuses declared targets that were not approved, so a tool call cannot wander to a host nobody signed off. Each change is written to the task's activity history with who made it. Leave it on.
- **Approvals (turbo off).** With turbo off, autonomous actions wait for a human to approve them. This is how you stay in the loop: review what each intent will do before it runs. Turn turbo on only for a target and a scope you fully trust, and only if the user accepts it. The bundled MCP server deliberately leaves turbo off unless the call sets it.
- **Budgets.** Token and turn budgets bound a task so it cannot run forever. Set them to the engagement, and treat a budget that is spent as a checkpoint to review progress, not as a wall to push through.
- **Sandbox egress.** Workers run in sandboxes whose outbound connections are governed by an egress list. That list, not the target gate, decides a worker's sockets. Keep it tight.

## Launching a task

Pick whichever surface the user has given you a credential for.

- **Web UI.** Open the panel, create a task, set the goal, pick the scope, confirm the target gate is on and turbo is off, then start it. The task overview is where you watch intents, approve actions, and read findings.
- **REST.** Create a task with `POST /api/tasks`. Send the goal and scope in the body, and set `"turbo": false` to review requests yourself. Authenticate with the token the user gave you. For example, a request to `https://artex.example/api/tasks` with a JSON body naming the goal and the in-scope target, and a bearer token in the header. The `.example` host is a placeholder; use the instance's real base URL.
- **MCP.** If the user has connected ARTEX's bundled MCP server, create a task with `artex_create_task`. It leaves turbo off unless you set it, which is the safe default; pass the goal and the scoped target.

Whichever you use, name one goal and one scoped target per task. A vague goal makes the planner wander; a precise one ("find and prove access-control flaws in the ordering API at <in-scope host>") keeps it on the risk that matters.

## Staying in the loop

- Watch the task overview. The planner dispatches intents; workers run tools; results write back into the asset graph (what exists) and the exploration graph (what was tried and why).
- With turbo off, approve each autonomous action only after you have read what it will do. Deny anything that would touch an out-of-scope asset or run a technique the rules of engagement forbid.
- You can pause or stop a task at any time. If you see evidence of a prior real breach, a safety-critical system, or anything that could cause lasting harm, stop and escalate to the client before going further.

## Findings and evidence

- A finding in ARTEX carries the recorded request and response that justify it; a MITM proxy and a browser extension capture the real traffic. Read the evidence, do not take the label on trust.
- Verify each finding yourself before you report it: is the case reachable, is it in scope, does the captured exchange really show the impact? Keep what survives, with the concrete request that reproduces it. Mark what you could not confirm as a lead for retesting, not a vulnerability.
- Retests are bound to the same request and response, so you can show a fix closed the exact path.
- Export the task's findings and evidence for the report through the panel, and fold them into the engagement's deliverable. Handle them as the client's secrets: keep them where the engagement says, and do not send them to third-party services.

## Safety

ARTEX runs real tools against real systems. Everything the penetration-tester agent must not do holds here too: stay inside the written scope, do not run destructive or denial-of-service techniques unless the rules of engagement name them, leave no access behind, and clean up test artefacts. ARTEX's gates help you keep these limits; they do not replace your judgement.
