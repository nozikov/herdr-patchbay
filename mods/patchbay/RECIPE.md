# Patchbay

The sidebar of a many-agent workspace: a brand row, then a list of worlds, their projects and agent sessions, or the same sessions sorted by what they need from you. Its windows (new session, settings, tasks, history, search, ideas, git) open over Herdr's window.

![Patchbay](preview.png)

## What you see

- Brand block, 46px: Herdr logo, "Herdr", a search button.
- A 36px head: tabs **Worlds** and **Status** (red count of waiting sessions), **+**.
- **Worlds:** world heads (colour square or picture, bold 13px name), project heads (folder icon), session rows (30px, 26px compact): state mark, name, age. Tasks group their sessions. Unplaced agents are under **Other**. Empty: "No sessions".
- **Status:** groups **Decide**, **Done**, **Working**, **Free** (by day); 46px rows: state tile, name, age; project chip in the world's colour, and the agent's question, result or current action.
- Colours from `lib/tokens.js`: dark sidebar `#2b2d30`, light `#f2f0e7` or `#f6f6f6`; waiting `#f75464`, working `#f2c55c`, done `#5fad65` (dark). Font Inter (bundled), mono JetBrains Mono.

## How it behaves

- working: yellow mark hopping on a pad. blocked: red mark pulsing 10 s, red-tinted row. done: green mark, blue dot until opened. idle: grey or no mark. Asleep: moon. Blocked by you: padlock.
- Click opens a session; right click or ⋯ opens its menu; hover shows a card; heads fold; hovering a world offers **Coordinator**; hovering a project offers **+**.
- ⌘N new session (with no projects it opens ready to create a world and a project), ⌘E next waiting, ⌘⇧F search, ⌘, settings.

## Built from

- One mod, many blocks, chosen by `props.role`: none (sidebar), `brand`, `keys` (a 0px block that receives the keys and runs the windows), and roles it opens itself as overlays (`new`, `menu`, `settings`, `tasks`, `ideas`, `history`, `find`, `git`, and others).
- `lib/` pure logic, `ui/` views, `roles/` behaviour, `io/` programs and files, `bin/` agent commands, `skills/patchbay-sessions/` the skill that teaches agents to use them.
- Herdr functions: `spaces`, `panes`, `terminals`, `knownAgents`, `exec`, `run`, `openOverlay`, `shared`, `watchFolder`, `notify`, `pickFolder`; commands such as `tab.new`, `space.new`, `tab.settle`, `tab.close`, `layout.resize`, `app.theme`.
- It opens `patchbay-chat`, `patchbay-code` and the shipped `menu` family; the layout's other mods read the colours and session list it publishes in shared state.
- Programs, files and network: see [README.md](README.md).

## Watch out

- Agent state comes from Herdr and from each agent's own logs; an agent without readable logs shows less.
- A world with no sessions is not listed in the sidebar; it is in Settings → Worlds & projects.
- A project is matched by folder: the longest of a project's folder, extra repositories and worktree folders that contains the session's folder.
- Files under `bin/` must be executable and linked onto `PATH` (see the layout recipe).
- macOS only. It assumes the layout's node ids (`sidebar`, `panel`, `panel-body`, `stripe`).

## Done when

- The `keys`, `sidebar` and `brand` blocks start and `herdr-app check` passes.
- ⌘N creates a world, a project and a session.
- A working agent's mark turns yellow; a question turns it red and puts it under Decide.
- `patchbay-state` in a session's terminal lists the world.
