# Patchbay pane header

A 36px header over each terminal in the [Patchbay](../../RECIPE.md) layout, with a Terminal / Chat switch.

![Patchbay pane header](preview.png)

## What you see

Left to right: the agent's mark, the name (13px bold), the folder (mono, muted), the state, buttons on hover, and **Terminal** / **Chat** with the current one underlined in the accent colour.

## How it behaves

Working turns the mark yellow and it hops; blocked shows a red "Needs you" badge; done is green; idle grey. A click focuses the pane. **Chat** shows the conversation (also ⌘J). Hover shows split right, split down, zoom, close.

## Built from

One mod used as the layout's pane header (`pane.header.content`), with `pane.split`, `pane.zoom`, `pane.close`, `pane.focus`.

## Watch out

The switch appears only for panes running an agent with a chat, and works only with the Patchbay mods beside it.

## Done when

Each pane has the header, and Chat switches an agent's pane to its conversation.
