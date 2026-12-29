# Ports

A button in a status row that shows how many local servers your projects run. Its popup lists every listening TCP port and which session started it, with buttons to open, copy or stop it.

![Ports](preview.png)

## What you get

- A plug icon with a count. Servers of apps, the system and the agents themselves are not counted.
- A popup grouped by session, project or folder. Apps and agents are folded at the bottom.
- On hover: open `http://localhost:<port>` in the browser, copy the address, stop the process.
- A click on a session row goes to its tab.

It works without Patchbay. Then only terminals that run an agent count as sessions, there are no status lights or project chips, and the colours are dark. A server started from a plain shell tab shows as "no session" with its folder.

## Install

Say to a Herdr agent:

> Add the Herdr mod github.com/nozikov/herdr-patchbay/tree/main/ports

By hand:

1. Copy `ports/mods/patchbay-ports` to `~/.config/herdr-app/mods/`.
2. Herdr's own layouts are read-only, so duplicate yours first (`layout.clone`).
3. In your copy, add a block to a row at the bottom of the work column:

```json
{ "id": "tools", "type": "row", "size": { "px": 28 }, "children": [
  { "id": "ports", "type": "block", "content": { "mod": "patchbay-ports" }, "size": { "px": 50 } }
] }
```

4. Optional key, in `~/.config/herdr-app/keys.json`:

```json
{ "global": { "cmd-shift-u": "patchbay-ports.open" } }
```

Merge it with what you have. The key works while the block is in the shown layout.

## What it runs and reads

Programs:

- `lsof`: listening TCP ports, and the working folder of the processes behind them.
- `ps -axo pid=,ppid=,args=`: all processes with their command lines, to find which terminal started a server.
- `kill <pid>`: only when you press Stop. It sends the normal termination signal, **without asking first**, after checking that the process still listens on that port.

Reads: Herdr's terminals, tabs, spaces and known agents, and shared state published by Patchbay. No files.

Writes: no files of its own. The list of ports (port, process id, name, folder) goes to Herdr's shared state, which Herdr saves in `shared.json`.

Network: the mod makes no requests. "Open" asks the system browser to open a localhost address.

It scans at start, when the popup opens, and every 10 seconds while the window is active.

## Requirements

- macOS, with its `lsof`, `ps` and `kill`. If `lsof` fails, the list is not updated.
- `lsof` runs as you, so servers of other users are usually not listed.

## License

MIT
