# World pictures

A world may have a picture. It takes the place of the coloured square; the world's colour stays on the project chips.

## Where it is drawn

- 16 px (`size.icon`) wherever the square is; 12 px in the corner of a rail tile and inside a project chip (Status, History, Ports); 14 px (`size.glyph`) on the world buttons above the boards.
- A world without a picture, or whose file is gone or broken, keeps the square. A list with at least one picture gives every mark a 16 px cell, so the names stay in line.
- A coordinator of a world with a picture shows it in place of the coordinator icon (`program.pic`, `glyphOf`, `pictureSignal`); on the world's own head in Worlds the icon stays.
- The path travels next to `hue` in every model (`markOf`, `lib/world-mark.js`), as `pic`. A lookup from `hue` would not do: two worlds may share a hue. Drawing the picture over the square would not do either: the square would show through a transparent picture.

## Storage

- `config.json`: a world may have `picture`, a bare file name `w-<time>-<random>.png`. Any other value is ignored.
- The file is `data/patchbay/world-pictures/<name>`, always a 128 px square sRGB PNG made by `sips` (macOS). `image()` takes only paths relative to the Herdr folder and remembers a file outside `mods/` by its name, so a new picture always gets a new name.
- The file is checked when the config is loaded (the PNG's start and end). There is no timer; a config without pictures costs no file operation.
- Replacing or removing a picture, and deleting its world, delete the old file once the config is saved. What a closed window left (older than an hour and not in the config) goes when the owner next looks for a picture.

## A picture from a site

Nothing is asked until the owner presses «Find». Order: apple-touch-icon, `link rel=icon`, the web manifest, `/favicon.ico`. Everything of 128 px and more is equally sharp once stored, so there the order decides; below that the largest wins.

The address, the page and the picture are untrusted (`lib/site-address.js`, `lib/site-icons.js`, `io/site-fetch.js`, `io/world-pictures.js`):

- `https` only; `http` only when the owner typed it. No user or password in an address.
- Every address, each redirect included, is resolved first (`dscacheutil`). If any of its IPs is not public the address is refused; `curl` is then pinned to the checked IPs (`--resolve`), so a second DNS answer cannot change the target. A VPN that answers every name with a stand-in address (198.18.0.0/15) hides where the site really is, so the request is refused too, with words that say so. No proxy, no `.curlrc`, no cookies, no referrer, a generic user agent.
- We follow redirects ourselves, at most 5 per file. The page may lead to another host (the site has moved). Pictures are taken only from that final host, its parent or its subdomains: a picture kept on a foreign CDN is skipped, and icon services are never asked.
- A connection that did not open or broke is tried again: three attempts, which wait 2, 3 and 5 s for it to open (TLS included), so a site that never answers is given up after 10 s. A live connection opens in 0.1 to 0.6 s; the last wait is for a slow network. The attempts share the 12 s of their request, and each one resolves and checks the address again. An answer with an error status, a refused address, a VPN, a bad certificate and too big a file are not tried again.
- Limits: 12 s per request (each redirect is a request), 40 s in all, 2 MB per file, 6 pictures, 25 megapixels.
- Programs get their arguments as an array; an address never enters a shell string.
- The kind is read from the bytes, not the name or the declared type. An SVG with entities, scripts, embedded or outside content is refused; any other is drawn to PNG.

A file the owner picks passes the same checks, with a limit of 10 MB.
