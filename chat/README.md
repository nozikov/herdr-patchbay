# Patchbay chat

A chat view of the coding agent in your terminal. It sits in a Herdr block, follows the agent you have focused, and draws that agent's own session log as a conversation: your messages, its answers, the work it did, and a box to write the next message. The agent keeps running in its terminal; the chat reads its log and types into that terminal for you.

![Patchbay chat](preview.png)

## What you get

- The conversation with Markdown, code blocks with copy and line wrap, Mermaid diagrams, pictures, previews of HTML pages, and file and link chips.
- Tool work folded into short lines ("read 2 files, ran a command") that open on click.
- A message box with attachments (drop, paste or the paperclip), slash command suggestions, and a queue: what you send while the agent works waits its turn.
- A Stop button, and the agent's model and reasoning level in a menu next to Send.
- The context used, in percent, for Claude Code and Codex.
- Answering the agent from the chat: Claude Code's questions and permission requests, and command approvals of Codex and OpenCode when their local server is running.
- Find in the conversation (⌘F), jumps to your previous message (⌥↑) and to the latest one (⌥⌘↓).

Used alone, the chat stands beside the terminal and has no Terminal/Chat switch. "Open terminal" focuses the agent's pane. Click the message box to type in it. With the whole of Patchbay the chat takes the terminal's place and gets the switch.

## Install

Say to a Herdr agent:

> Add the Herdr mod github.com/nozikov/herdr-patchbay/tree/main/chat

By hand:

Run these in a terminal inside Herdr (elsewhere, use `~/.local/bin/herdr-app` for `herdr-app`).

1. Copy the four mods. Keep their names: the code refers to them.

```sh
git clone https://github.com/nozikov/herdr-patchbay
mkdir -p ~/.config/herdr-app/mods
cp -R herdr-patchbay/chat/mods/* ~/.config/herdr-app/mods/
herdr-app check ~/.config/herdr-app/mods/patchbay-chat
```

2. Herdr's own layouts are replaced on every start, so make your own copy of `main`. The window switches to it.

```sh
herdr-app do layout.clone '{"name":"main","as":"mine"}'
```

3. Open `~/.config/herdr-app/layouts/mine.json`, find the object with `"id": "sheet"`, and in its `children` add the
chat right after the object with `"id": "main"`:

```json
{ "id": "chat", "type": "block", "content": { "mod": "patchbay-chat" }, "size": { "px": 420 }, "min": 280 },
```

Save: the window picks the change up at once. To go back: `herdr-app do layout.switch '{"name":"main"}'`.

`patchbay-models` (the model menu) and `patchbay-picture` (the full-size picture and page viewer) open as popups. They need no block.

## Settings

The chat has no settings screen. Used alone it is in English and follows Herdr's light or dark theme. The one thing it remembers as a preference is line wrap in code blocks, set with the button on a code block.

## What it runs and reads

Read this before you trust the mod. It can type into your terminals and it reads your agents' conversations.

**Types into the agent's terminal** (`hc send`, `hc keys`): your messages, the answer you pick, Stop, a model change. A model change that cannot be made in place quits the agent and types its resume command into the shell, keeping its launch flags.

**Reads terminals and Herdr** (`hc get`, `hc read`): the state of the agent's terminal and the last lines of its screen.

**Programs it runs**
- `sh`, `python3`, `awk`, `tail`, `ps`, `pgrep`, `lsof`, `env`, `find`, `rm`, `mv`, `chmod`, `uname`, `stat`, `od`, and the other basic shell tools (`grep`, `sed`, `head` and the like)
- `jq` (if installed), for Claude Code's model settings
- `sqlite3` and Python's SQLite, for OpenCode's, Codex's and Antigravity's conversation databases
- `opencode api …` and `opencode models`, for OpenCode; `agy models`, for Antigravity
- `osascript`: files and pictures on the clipboard when you paste, drawing HTML pages, finding installed browsers and their icons, opening a page in the browser
- `sips` (or ImageMagick's `magick`), to resize pictures
- `open`: a document in its app, a file or folder in Finder, a link in the browser you chose
- `sandbox-exec` and `taskpolicy`, around the drawing of HTML pages
- `hc put` and `hc exec`, for agents on another Herdr machine

**Files it reads outside its own folder**
- Claude Code: `~/.claude/projects/` (session logs, subagent logs), `~/.claude/sessions/`, `~/.claude/settings.json`, `~/.claude.json` (only the list of model names is taken), `skills/` and `commands/` in `~/.claude` and in the project's `.claude`
- Codex: under `~/.codex` (or `CODEX_HOME`): `sessions/`, `config.toml`, `models_cache.json`, `state_*.sqlite`
- Pi: `~/.pi/agent/` (sessions, settings, model list)
- OpenCode: `~/.local/share/opencode/opencode.db` (or `OPENCODE_DB`)
- Antigravity: `~/.gemini/antigravity-cli/` (settings, conversations), `~/.gemini/config/skills`, `~/.agents/skills`, the project's `.agents/skills`
- Files named in a conversation: the chat checks that they exist, shows the pictures, and draws a preview of HTML pages. Files you attach.

**Files it writes outside its own folder**
- `~/.config/herdr-app/data/patchbay/`: unsent drafts and queued messages (deleted after 7 days), pasted attachments, picture and diagram caches, browser icons
- `~/.local/share/patchbay/`: a copy of each OpenCode conversation you open in the chat (`opencode-logs/`, not cleaned up) and the Antigravity model list
- The system clipboard, when you press Copy

Herdr itself, not the chat, adds `"link_handlers": ["patchbay-code"]` to your own layout (`mine.json`) the first time it sees `patchbay-code` there: Cmd-click on a path in a terminal then opens a code tab. Edit that line to turn it off.

For an agent on another machine the same log reading runs on that machine, and attachments are uploaded to it.

**Network.** The chat's own code fetches nothing from the internet. It talks to Codex's server over a local socket and to OpenCode through the `opencode` program; `opencode` and `agy` may use the network themselves. A link opens in your browser when you click it. HTML pages named in a conversation are drawn in a sandbox without network access: the small preview with scripts off, the large view with the page's local scripts on. "Open in browser" opens the page in your browser with no sandbox.

## Requirements

- macOS, with the Herdr app.
- `python3` (it comes with Apple's Command Line Tools). Without it, pictures, page views and file chips do not work, and neither do several agents' conversations.
- At least one of: Claude Code, Codex, OpenCode, Pi, Antigravity. In a tab without one the chat says "No agent in this tab".
- `jq` is optional. Without it the model menu uses its built-in list for Claude Code.
- The first run of `claude` in a new folder asks you to trust the folder. Answer that in the terminal.

**Code files.** A chip for a code or text file opens it in a code tab. That is `patchbay-code`, one of the four mods above (it also has [its own page](../code) and works alone). Without it those chips have no type icon and do not open.

## License

MIT. See the `NOTICE` file in each mod folder: the chat and the model menu began as mods of Shepherdr and have been rewritten since; parts are adapted from other projects.
