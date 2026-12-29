# Patchbay picture

A dialog that shows one picture or one HTML page large. It is a part of the Patchbay chat, not a mod to install by itself.

![Patchbay picture](preview.png)

## What you see

A 36px bar with the file name and ✕ (for a page also "Refresh" and "Open in browser"), and below it the picture on the canvas colour `#1a1b1e`, or the page as a scrolling column at most 1280px wide with a note line when something was left out.

## How it behaves

A click on the picture or on ✕ closes it. In a page, arrows, Page Up/Down, Space, Home and End scroll. While a page is drawn it says so; a missing, empty, too large or blank page gets its own line. It shows no agent status.

## Built from

One `View`, opened by the chat with `openOverlay({mod: "patchbay-picture", kind: "dialog", modal: false, frame: "none"})`. `props`: either a picture `path` with `w` and `h`, or a `page` file with the width, theme and words; `name`, colours and sizes. A page is drawn by `python3` running `osascript` with WebKit under `sandbox-exec`, sliced into pictures, and shown in a virtual list.

## Watch out

A page is untrusted: no network, a time, CPU and memory limit, and reads only beside the page. The picture itself must already be a file Herdr can show; the chat prepares it.

## Done when

A click on a picture in the chat opens it here, and a page with a remote script draws without any request leaving the computer.
