# Cyber Detective: The Missing Files (mobile)

The Flutter version of the [web game](../web). Unreleased research data has leaked from the fictional Halcyon Ridge Observatory. You investigate in a simulated Linux terminal: explore files, search logs, inspect permissions, trace the transfer, and close the exposure. Five missions, roughly 20 to 30 minutes.

> **This is a simulated terminal.** It runs entirely on the phone on a virtual filesystem with a documented subset of Linux commands. It does not run Kali Linux or a real shell, and it makes no network connections. All people, data and IP addresses are fictional.

## Run it

```bash
flutter pub get
flutter run            # on a connected phone or emulator
flutter test           # parser and shell tests plus a full scripted walkthrough of the case
flutter build apk --debug
```

On the development PC, Smart App Control blocks Flutter's `gen_snapshot.exe`, so only debug builds work there. Build release APKs on a machine without that policy.

## How it works

The terminal is a Dart port of the web game's engine, not a wrapper around it:

```
lib/src/terminal/
  parser.dart      Quotes, escapes, $VARS, ~, globs, pipes, redirects, ; && ||
  shell.dart       Pipelines, sudo, redirects (opened as the player, like bash), globbing, Tab completion
  vfs.dart         Virtual filesystem with owner/group/other permission checks and the sticky bit
  commands.dart    Every supported command (ls, cat, grep, find, stat, chmod, passwd, ...)
  docs.dart        Command reference for help, man and the Guide tab
lib/src/game/
  missions.dart    Mission text from assets plus the answer checks (Mission 5 checks the live filesystem)
  game.dart        Game controller: shell, progress, live task checks, saving
lib/src/ui/        Terminal, Case, Guide and Notes tabs
assets/data/       world.json (starting filesystem), docs.json, missions.json, exported from the web game
```

The phone version adds:

- A key bar under the terminal with Tab, ↑ ↓ history, ^C, and symbols like `|` `/` `~` `>` `2>/dev/null` that are slow to reach on a phone keyboard.
- Commands in the Case and Guide tabs that you can tap to paste into the terminal.
- Larger and smaller terminal text in the ⋮ menu, because a phone fits about 40 columns.

Progress, answers, notes, history and every change to the virtual files are saved to one JSON file in the app's private storage. **Reset case** in the menu erases it.

## Updating content from the web game

The world, command docs and mission text are exported from `../web/src`:

```bash
node tool/dump-kali.mjs ../web assets/data
```

The answer checks are code, so port any changes to them into `lib/src/game/missions.dart` by hand. If the world's shape changes, bump `saveVersion` in `lib/src/game/game.dart` so old saved filesystems are not reused.

To regenerate the launcher icons from the SVG master:

```bash
npm install --prefix tool --no-save @resvg/resvg-wasm@2.6.2
node tool/make-icons.mjs ../../app-icons/kali/app-icon.svg .
```
