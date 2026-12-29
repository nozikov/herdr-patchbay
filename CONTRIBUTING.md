# Contributing

I build Patchbay for my own daily work, and share it because it may help with yours.

- **Bug fixes are very welcome.** A clear report helps just as much as a pull request.
- **Ideas are welcome too.** I take the ones that fit how I work, so not every good idea will land here.
- **Planning something big?** Open an issue first, so your time isn't wasted.
- **A "no" is about fit, not about your work.** Fork it and make it yours: that's what the license is for.

## Set up

```sh
git clone https://github.com/nozikov/herdr-patchbay
cd herdr-patchbay
npm ci
npm test
```

`npm test` runs every test and the quality gate. See [docs/quality-gate.md](docs/quality-gate.md). The type files
of the host (`gpui-kit.d.ts`, `herdr.d.ts`) are written by Herdr into an installed mod and are not in the
repository.

The `usage-limits` and `issues` folders are packages of their own, with their own `package.json` and tests: run
`npm ci && npm test` inside them.

## Change a mod

- Change the code under `mods/`. The folders `chat`, `code`, `files`, `disk`, `ports` and `notices` are copies for
  the Herdr gallery: after a change run `node tools/public/entries.mjs`.
- Look at your change: [docs/preview.md](docs/preview.md) draws every screen from the mods' own code.
- Colours and sizes come from [docs/design-system.md](docs/design-system.md).
- How it is put together: [docs/architecture.md](docs/architecture.md).

## Send it

One change per pull request. Say what you saw before and what you see now; a picture helps for anything visible.
