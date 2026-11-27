# Cyber Detective: The Missing Files

An educational browser game for beginners who are curious about Linux, Kali Linux and
cybersecurity. Unreleased research data has leaked from the fictional Halcyon Ridge
Observatory. You are the incident investigator. You explore files, search logs,
inspect permissions, trace a transfer, and fix the exposure, all in a terminal.

Five connected missions, roughly 20 to 30 minutes.

> **This is a simulated terminal.** Version one runs entirely in the browser on a
> virtual filesystem with a documented subset of Linux commands. It does **not** run
> Kali Linux or a real operating-system shell, and it makes no network connections.
> All people, data and IP addresses are fictional (IPs come from the RFC 5737
> documentation ranges).

## Run it

Requires Node.js 22 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # engine tests plus a full scripted walkthrough of the case
npm run build      # static site in dist/
npm run preview    # serve the production build
```

`dist/` is a plain static site, so it can be hosted anywhere.

## The missions

| # | Mission | Skills |
|---|---|---|
| 1 | Find the case briefing | `help` `pwd` `ls` `cd` `cat`, absolute and relative paths |
| 2 | Investigate the logins | `grep` `head` `tail` `wc`, pipes, reading `auth.log` |
| 3 | Find the exposed research file | `find` `ls -l` `stat` `id`, owner/group/other permissions |
| 4 | Trace the transfer | `ls -a` (hidden files), `cut` `sort` `uniq -c`, corroborating evidence |
| 5 | Close the exposure | `chmod`, `sudo`, `passwd -l`, preserving evidence |

Text answers are checked against the facts of the case, and common misreadings get
targeted feedback (for example, the internal backup is large but expected). Every
solved objective explains *why it matters*. Mission 5 objectives are checked against
the **live state** of the virtual filesystem: the file mode and `/etc/shadow`.

The full evidence chain, timeline and solution (spoilers) are in
[`docs/CASE_DESIGN.md`](docs/CASE_DESIGN.md).

## Supported commands

`help` `man` `pwd` `cd` `ls` `cat` `head` `tail` `grep` `wc` `sort` `uniq` `cut`
`find` `stat` `id` `groups` `whoami` `chmod` `sudo` `passwd` `usermod` `echo` `touch`
`mkdir` `rm` `cp` `mv` `history` `clear` `date` `hostname` `uname` `hint`

Shell features: pipes `|`, redirects `>` `>>` `<` `2>` `2>>` `2>&1`, `/dev/null`,
command lists `;` `&&` `||`, single and double quotes, backslash escapes, `*` `?` `[...]`
globs, `~`, `$HOME` `$USER` `$PWD`, Tab completion and history.

Each command supports the subset of options documented in its `help` entry (also shown
in the in-game Field Guide). Tools outside the scope of version one (editors, `ssh`,
`nmap`, `curl`, `tar`, package managers) print a clear "not simulated" message instead
of failing silently.

### How the simulation behaves like Linux

- **Real permission checks.** Every file has an owner, a group and a mode. Reading needs
  `r`, entering a directory needs `x`, and creating or deleting needs `w` on the
  directory. `/tmp` honours the sticky bit, and only the owner or root may `chmod`.
- **Accounts come from the virtual disk.** `/etc/passwd`, `/etc/group` and `/etc/shadow`
  are parsed on demand, so `id`, `groups` and `passwd -l` read and write real file data.
- **`sudo`** runs one command as root. It asks for no password (the game says so). As in
  real bash, redirections are still opened by your own user, so `sudo echo x > /etc/motd`
  is refused.
- **Timestamps are evidence.** The game never updates Access times on evidence files.
  `chmod` updates Change time, and `/cases/IR-0315/snapshot/` keeps the original `666`
  listing so the exposure stays visible after you fix it.

## Saving

Progress, answers, hints used, notes, command history, the current directory and every
change to the virtual filesystem are saved in `localStorage` (key
`cyber-detective:save`). **Reset case** in the toolbar erases them and restores the
pristine case. If storage is blocked (for example, in some private windows) the game
still works but does not save, and it tells you so.

## Project layout

```
index.html
src/
  main.js                 game controller: wiring, live checks, persistence
  styles.css
  terminal/
    parser.js             tokenizer and parser (quotes, globs, pipes, redirects, lists)
    shell.js              executes pipelines, expansion, sudo, redirects, Tab completion
    vfs.js                virtual filesystem and permission model
    docs.js               command reference used by `help` and the Field Guide
    commands/             reusable command handlers (nav, files, text, find, perms, misc)
  game/
    world.js              the initial filesystem and every evidence document
    logs.js               deterministic generation of auth.log, egress.log, badge export
    missions.js           missions, answer checks, feedback, hints, debriefs
    state.js              localStorage save/load and the virtual clock
  ui/                     terminal view, case panel, field guide, modals
tests/                    node:test suite (no extra dependencies)
docs/CASE_DESIGN.md       evidence chain and solution
```

The terminal never matches whole command strings to canned answers. Commands are
parsed, expanded and run by individual handlers against the virtual filesystem. That
is why `grep ... | grep ... | wc -l`, `cut | sort | uniq -c` and any other
combination work.

## Build tooling note

`package.json` uses an npm `overrides` entry to replace Rollup's native binary with
`@rollup/wasm-node`, its official WebAssembly build. This keeps installs working on
machines where Windows Application Control blocks unsigned native Node modules, which
it does on the machine this was developed on. The WASM build is a little slower but
behaves the same everywhere. Remove the override if you prefer the native binary.

## Future extensions (not in version one)

- Real Linux lab environments (containers or VMs) for the same case
- Network investigation with real tools (`nmap`, packet captures)
- Docker-based challenge packaging
- Accounts, cloud saves, classrooms and leaderboards
- Multiplayer or instructor-led modes
- More cases: phishing, web application logs, privilege escalation

## Inspiration

The interaction and learning structure were inspired by
[OverTheWire Bandit](https://overthewire.org/wargames/bandit/),
[picoCTF](https://picoctf.org/) and
[OWASP Juice Shop](https://owasp.org/projects/juice-shop), with background from
[What is Kali Linux?](https://www.kali.org/docs/introduction/what-is-kali-linux/).
No challenges, solutions, branding or artwork were copied from them, and this project
is not affiliated with any of them.
