# Ports

A plug button with a number in a status row, and a popup that lists every listening TCP port on this computer under the session that started it.

![Ports](preview.png)

## What you see

**Button**, in a 50px wide block on `#2b2d30`: a 22px plate, radius 7, a 13px plug icon `#8b8f97` and the count of your own servers, 12px (grey `#8b8f97` at zero, `#a3a6ae` above).

**Popup**, 420px wide, background `#2b2d30`, Inter 13px `#dfe1e5`. Top to bottom:

1. Head, 36px: plug icon, "Ports", on the right "N in projects · M in apps" (with "K in agents" between when there are any), 11px.
2. List, at most 440px, scrolling. Per group a 30px heading (status light, name in semibold or "no session", worktree name with a branch icon, a 16px project chip tinted with the world's colour, or the folder name), then a rounded block `#33353a` of 46px rows: port in a 64px JetBrains Mono semibold column; what runs, like `node · vite`; under it `localhost:5173` in mono 11px `#9c9fa7`.
3. Foot, 30px: folds "Agents · N" and "Apps and the system · N", shown only when not empty.

With nothing of yours listening: "Your projects listen on no ports now".

Order: sessions (waiting, working, others, then by name), projects, folders; rows by port.

## How it behaves

- Status lights come from Patchbay's session state. waiting: red `#f75464` dot with a halo, pulsing. working: yellow `#f2c55c` arc with a hopping dot. done: green `#5fad65` ring. idle: empty. Motion stops 10 seconds after the state appears. A session with a world picture or glyph shows that instead. blocked has no light of its own here. Without Patchbay every session reads as idle.
- A click on the button or `patchbay-ports.open` opens the popup; a second press of the button, Esc or a click outside closes it. Before the pointer has ever been over the button, the key opens it at the pointer.
- Hovering a row highlights it and shows open, copy and stop icons with tooltips. Agent rows offer only copy.
- A click on a row or heading that has a tab selects the tab and closes the popup.
- Opening a fold reopens the popup at the new height; one fold at a time.
- Stop ends the process at once, with no confirmation.

## Built from

- Layout: a `block` `"content": { "mod": "patchbay-ports" }`, `"size": { "px": 50 }`, in a 28px `row` at the bottom of the work column.
- `keys.json` (optional): `"cmd-shift-u": "patchbay-ports.open"`.
- Mod `patchbay-ports`; `mod.json` is `{ "place": "none", "title": "Patchbay ports", "overlay": { "kind": "popup", "width": 420, "height": 480 } }`. One view: the block (button, scanner, `nextCommand()`), or with `props.view = "popup"` the list.
- `herdr`: `exec`, `terminals`, `panes`, `spaces`, `knownAgents`, `home`, `shared`, `setShared`, `props`, `settings`, `window`, `layout`, `nextCommand`, `openOverlay`, `closeOverlay`, `run("tab.select")`, `run("layout.select")`; `cx.open_url`, `cx.write_to_clipboard`.
- Programs: `lsof -nP -iTCP -sTCP:LISTEN -F pcn`, `lsof -a -d cwd -F n -p …`, `ps -axo pid=,ppid=,args=`, `kill`; each with a 5 second limit.
- Who started it, first match: the agent process itself; a known agent program; a session terminal among the parent processes; the one agent session whose folder holds the server's folder; a Patchbay project; an app (no folder or `/`, a system path, an `.app` binary, `~/Library` or a dot folder other than `~/.herdr`); else the folder.
- The block publishes shared `patchbay.ports`; the popup draws from it.
- Art: `ports`, `arc`, `branch`, `chevron-down`, `chevron-right`, `copy`, `external`, `stop`, `x` SVGs.

## Watch out

- The block does the scanning. Without it in the shown layout there is no list and no key.
- Check again that the process still listens on the port before `kill`, and never kill pid 1 or lower.
- `lsof` exits 1 with no output when nothing listens; that is an empty list, not an error.
- The address is always `localhost`, whatever interface the server listens on, and "open" always uses `http`.
- Without Patchbay the colours are fixed (dark) and the words English; only agent terminals are sessions.
- Icons are loaded by the path `mods/patchbay-ports/icons`; a renamed mod must rewrite it.

## Done when

- With `python3 -m http.server 8765` running in a project folder, the popup lists 8765 and the count includes it.
- Started by an agent in a session, the port is listed under that session and a click on it selects the tab.
- Copy puts `localhost:8765` in the clipboard; open shows it in the browser.
- Stop ends the server and the row disappears.
- A second press of the button closes the popup.
