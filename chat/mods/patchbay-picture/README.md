# Patchbay picture

The dialog in which the Patchbay chat shows a picture or an HTML page full size. It is part of the chat and has no gallery entry of its own. It does nothing by itself.

![Patchbay picture](preview.png)

## What you get

A picture fitted to the window, or a scrollable view of a page with "Refresh" and "Open in browser".

## Install

Install the chat; it brings this mod:

> Add the Herdr mod github.com/nozikov/herdr-patchbay/tree/main/chat

By hand, copy `chat/mods/*` into `~/.config/herdr-app/mods/`. This mod needs no block in a layout.

## Settings

None.

## What it runs and reads

It shows the picture file the chat names. For a page:

- Runs `python3`, which runs `sandbox-exec`, `taskpolicy` and `osascript` (WebKit) to draw the page into pictures. The sandbox has no network. The page's local scripts run inside it.
- Reads the HTML file, and style, script, picture and font files next to it. For a page that sits directly in your home folder or above it, nothing next to it is read.
- Writes the drawn pictures to `~/.config/herdr-app/data/patchbay/chat-pictures/`.
- "Open in browser" runs `osascript` (or `xdg-open` if that fails) to open the file in your default browser, outside any sandbox.

It makes no network requests of its own.

## Requirements

macOS, `python3`, and the `patchbay-chat` mod.

## License

MIT.
