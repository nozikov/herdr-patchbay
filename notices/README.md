# Notices

Herdr's notifications as a stack of cards at the top right of the window. What needs you stays until you deal with it; the rest goes away by itself.

![Notices](preview.png)

## What you get

- Up to three cards, newest on top. Repeats join into one card marked `×2`, `×3`.
- "Needs you" and error cards stay until closed; a "needs you" card also goes once the agent is no longer blocked. Others leave after 10 seconds.
- A click on a card runs its action, such as going to the agent. A × closes one card, "Close all" closes the stack.
- A card about a machine that needs a login shows the command with a Copy button.

It works without Patchbay. Then there is no project line, no line quoting the agent and no settings, and the colours are dark.

## Install

Say to a Herdr agent:

> Add the Herdr mod github.com/nozikov/herdr-patchbay/tree/main/notices

By hand:

1. Copy `notices/mods/patchbay-notices` to `~/.config/herdr-app/mods/`.
2. Herdr's own layouts are read-only, so duplicate yours first (`layout.clone`).
3. At the root of your copy add:

```json
"toast": "patchbay-notices"
```

It needs no block. It now shows every notification in that layout, Herdr's own and other mods'.

## What it runs and reads

Programs: none. Files: none read or written by the mod. Network: none.

It reads Herdr's list of agents and shared state published by Patchbay. The cards on screen (titles and text) are kept in Herdr's shared state, which Herdr saves in `shared.json`. A card's action runs the app command the notification asked for. Copy puts `hc machine login <name>` in the clipboard and does not run it.

## Requirements

- macOS. Nothing else to install.

## License

MIT
