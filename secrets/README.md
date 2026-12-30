# Secrets

A small program that keeps passwords and tokens in the macOS keychain and gives one to a command only after you allow it with Touch ID.

![Secrets](preview.png)

It is not a mod. It is a separate program for Patchbay, off by default, and the Herdr gallery does not install it.

## Why

Agents run commands, and some commands need a password. The usual places for it, a `.env` file or your shell's settings, are open to every agent all the time. Here the agent knows only the name, such as `ORDERS_DB_PASSWORD`, and the command it starts gets the value.

## How it works

Your agent starts the command through `patchbay-secret`:

```sh
patchbay-secret run --with ORDERS_DB_PASSWORD -- scripts/refund-report.sh --month 2026-11
```

A window in Herdr shows the session, the whole command and the name of the secret:

- **Once** gives the secret for this run. Touch ID confirms it.
- **Always** also asks for Touch ID, then remembers the script, and later runs get the secret without a question. If the script or its interpreter changes, you are asked again. For a program that is not a script it remembers the exact command. Commands that can run anything, such as `env`, `curl`, `docker` or `npx`, have no "Always".
- **No** refuses. No answer in two minutes is a refusal too.

The command finds the value in an environment variable of the same name. On a Mac without Touch ID, macOS asks for your password instead.

In **Settings → Secrets and variables** you add, change and delete secrets, limit one to some projects, take back an "Always", and read the journal of what was given and refused.

## Install

You need:

- macOS and [Patchbay](../README.md#install) as your Herdr layout. The question appears in its window: with Herdr closed, a command that needs your answer is refused.
- Swift 6 or later, from Xcode or its command line tools (`xcode-select --install`). The program is built on your Mac.

In a clone of this repository:

```sh
scripts/install.sh --with-secrets
```

This installs or updates Patchbay too. Then add your first secret in **Settings → Secrets and variables**, and tell your agents about it, for example in `AGENTS.md`:

```
scripts/refund-report.sh needs ORDERS_DB_PASSWORD. Run it as:
patchbay-secret run --with ORDERS_DB_PASSWORD -- scripts/refund-report.sh
```

After `git pull`, run `scripts/install.sh` in a terminal. If the program changed, two Touch ID windows move your secrets to the new build. Cancel them, and the old build stays with your secrets.

## Remove

1. Keep a copy of the values you still need: only this program can read them.
2. In **Settings → Secrets and variables**, delete the variables, then the secrets.
3. Run `scripts/secrets-install.sh remove`. Patchbay itself stays.

While the program still holds secrets or variables, step 3 refuses and removes nothing.

If you updated the program before, copies made by earlier builds can stay in the keychain. Delete them in Keychain Access: search for `patchbay-secret` and `patchbay-var`.

## What it protects from

- **Secrets lying around.** Values are in your login keychain, not in project files, shell settings or the agent's own environment.
- **Silent use.** A command you have not allowed gets nothing until you answer.
- **A changed script.** "Always" holds for the exact content of the script you allowed.

## What it does not protect from

It stops accidents and simple attempts. It is not a wall against an agent that attacks you on purpose: the agent runs as the same macOS user as you.

- **The command you allow has the secret.** If it prints the value, the agent reads it. If it sends the value somewhere, it is gone. Read the script before you say yes.
- **While the command runs**, other programs of yours can often read its environment, and the value in it.
- **"Always" covers the script, not what it calls.** The agent can change other files the script loads, the programs it finds through `PATH`, and its arguments.
- **A secret can be deleted or replaced** by another program of yours, though not read from the keychain.
- **Variables are not secret.** The Variables tab is for addresses and logins: any program can read them.

If a Touch ID window appears and you do not know why, cancel it.

## What it runs and keeps

- `patchbay-secret daemon`, a background program that macOS starts when you log in (`~/Library/LaunchAgents/tech.patchbay.secret.plist`).
- The command `~/.local/bin/patchbay-secret`.
- The program, its log and the journal in `~/.config/herdr-app/data/patchbay/secrets`. The journal has names and commands, never the values of secrets. A command line is written as it was typed, so do not put a password in it.
- No network requests.

Every detail and every known limit: [docs/secrets.md](../docs/secrets.md).

## License

MIT
