# Links in the chat

A link that comes into a session's chat offers the installed browsers and is easy to copy.

## How it looks and works

- A quiet plate under the paragraph: the link's name and, beside it, the site it really leads to. No buttons at rest.
- The pointer stays on the plate for 0.3 s: a strip under it gives the whole address, copying and the browsers' icons.
- A press on the plate opens the default browser, as a press on the link in the text does. The last chosen browser is
  not remembered.
- Safari, Dia and Chrome are shown when installed; Arc and Yandex Browser are off until turned on (settings → Chat →
  Links, `chat.linkBrowsers` in `config.json`). An empty choice leaves the address and copying.
- A bare address inside a phrase shortens to its site; on a line of its own it gives way to the plate. What is copied as
  the answer keeps the whole address.

## What Herdr gives

A handler inside a virtual list's item renderer throws, and the chat's rows are such a list, so `on_link_click` of a
`TextView` is out of reach there. The list tells the row and the place of a press, and the body tells where the pointer
is, but nothing tells where a word of the text was laid out. So the chat cannot know which link inside the text is under
the pointer, and a press on it opens the default browser by Herdr itself. A plate's place is known: its width is measured.

## An untrusted address

The agent writes the link, so (`links.js`, `chat/links.js`):

- Only `http` and `https`. A space, a quote, a backslash, a control or invisible sign (direction marks included) in the
  address means it is not a link for us. The check is made again at the press.
- The program is `/usr/bin/open` with an array of arguments: `-b`, the bundle id, the address. No shell, no joined string.
  The address starts with `http`, so it can never be read as a flag.
- The browser is one of the found and shown ones, chosen by a key; its bundle id comes from our own list
  (`browser-list.js`).
- The plate always shows the site the browser will go to: what stands before `@` is not it, and a site in other letters is
  shown in its `xn--` form. A name that is itself an address is replaced with the real site.

## Which browsers are installed

`installedBrowsers` asks the system (`NSWorkspace`, by bundle id, the way `open -b` looks) and draws each program's own
icon to `data/patchbay/browser-icons/<bundle id>-<program's date>.png`, so an updated program gets a new file name. It
runs when the pointer first comes to a link plate, then at most once in ten minutes, and when the settings open; never
while drawing and never on a timer. The settings and the chat hold copies of it (`quality/copies.json`).

## When links are read

The six newest answers at once, an older one when it comes into view (`linksOf` in `chat/file-rows.js`): reading all of a
long conversation in one drawing was stopped by Herdr. An answer shows at most
six plates, links and files together, and «ещё N».
