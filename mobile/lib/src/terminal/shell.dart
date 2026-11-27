// Executes parsed command lines against the virtual filesystem.
// Ported from the web game's src/terminal/shell.js.
import 'commands.dart';
import 'parser.dart';
import 'vfs.dart';

const playerName = 'investigator';
const hostName = 'archive01';

/// One piece of terminal output. [stream] is 'out' or 'err'; [cls] styles it.
class OutEvent {
  OutEvent(this.stream, this.text, [this.cls]);
  final String stream;
  final String text;
  final String? cls;
}

class RunResult {
  final List<OutEvent> events = [];
  bool clear = false;
}

/// Shell state owned by the caller and saved with the game.
class ShellState {
  ShellState({required this.cwd, this.oldpwd, List<String>? history}) : history = history ?? [];
  String cwd;
  String? oldpwd;
  final List<String> history;
}

class Hooks {
  String? Function()? hint;
}

class Completion {
  Completion(this.start, this.token, this.options);
  final int start;
  final String token;
  final List<(String text, bool dir)> options;
}

class Shell {
  Shell({required this.vfs, required this.state, Hooks? hooks}) : hooks = hooks ?? Hooks();

  final VFS vfs;
  final ShellState state;
  final Hooks hooks;
  bool sudoNoticeShown = false;
  int lastCode = 0;

  User get player => vfs.user(playerName)!;

  Map<String, String> env([User? user]) {
    final u = user ?? player;
    return {
      'HOME': player.home,
      'USER': u.name,
      'LOGNAME': u.name,
      'PWD': state.cwd,
      'OLDPWD': state.oldpwd ?? '',
      'HOSTNAME': hostName,
      'SHELL': '/bin/bash (simulated)',
      'PATH': '/usr/local/bin:/usr/bin:/bin',
      '?': '$lastCode',
    };
  }

  /// The prompt's cwd, with the home directory shown as ~.
  String promptCwd() {
    final home = player.home;
    final cwd = state.cwd;
    if (cwd == home) return '~';
    if (cwd.startsWith('$home/')) return '~${cwd.substring(home.length)}';
    return cwd;
  }

  /// Runs one line typed by the player.
  RunResult run(String line, {bool record = true}) {
    final result = RunResult();
    final trimmed = line.trim();
    if (trimmed.isEmpty) return result;
    if (record) {
      final h = state.history;
      if (h.isEmpty || h.last != trimmed) h.add(trimmed);
      if (h.length > 300) h.removeRange(0, h.length - 300);
    }

    List<ListItem> list;
    try {
      list = parse(trimmed, env());
    } on ParseError catch (e) {
      result.events.add(OutEvent('err', 'bash: ${e.message}\n'));
      lastCode = 2;
      return result;
    }

    var code = 0;
    for (var i = 0; i < list.length; i++) {
      final prev = i > 0 ? list[i - 1].next : null;
      if (prev == '&&' && code != 0) continue;
      if (prev == '||' && code == 0) continue;
      code = _runPipeline(list[i].pipeline, result);
      lastCode = code;
    }
    return result;
  }

  int _runPipeline(List<Command> pipeline, RunResult result) {
    var stdin = '';
    var code = 0;
    for (var idx = 0; idx < pipeline.length; idx++) {
      final cmd = pipeline[idx];
      final isLast = idx == pipeline.length - 1;
      final events = <OutEvent>[];
      void out(String text, [String? cls]) => events.add(OutEvent('out', text, cls));
      void err(String text) => events.add(OutEvent('err', text.endsWith('\n') ? text : '$text\n'));

      var user = player;
      List<String> argv;
      try {
        argv = _expand(cmd.argv, user);
      } catch (e) {
        err('bash: $e');
        result.events.addAll(events);
        return 1;
      }

      // ---- sudo: run the rest of the command line as root ----
      if (argv.isNotEmpty && argv[0] == 'sudo') {
        final r = _prepareSudo(argv.sublist(1), out, err);
        if (r == null) {
          result.events.addAll(events);
          code = events.any((e) => e.stream == 'err') ? 1 : 0;
          stdin = '';
          continue;
        }
        user = vfs.user('root')!;
        argv = r;
      }

      // ---- redirects ----
      // Like bash, redirections are opened by the player's own shell, even after sudo.
      final shellUser = player;
      ({String path, bool append})? outTarget;
      ({String path, bool append})? errTarget;
      var mergeErr = false;
      var redirectFailed = false;
      for (final r in cmd.redirects) {
        if (r.op == '2>&1') {
          mergeErr = true;
          continue;
        }
        final target = r.target!.value;
        if (r.op == '<') {
          try {
            stdin = vfs.readFile(target, state.cwd, shellUser);
          } on FsError catch (e) {
            err('bash: $target: ${e.message}');
            redirectFailed = true;
          }
        } else if (r.op == '>' || r.op == '>>') {
          outTarget = (path: target, append: r.op == '>>');
        } else {
          errTarget = (path: target, append: r.op == '2>>');
        }
      }
      if (redirectFailed) {
        result.events.addAll(events);
        return 1;
      }
      // Bash truncates the target before the command runs.
      if (outTarget != null && !outTarget.append) {
        try {
          vfs.writeFile(outTarget.path, '', state.cwd, shellUser);
        } on FsError catch (e) {
          err('bash: ${outTarget.path}: ${e.message}');
          result.events.addAll(events);
          return 1;
        }
      }

      final tty = isLast && outTarget == null;
      code = _exec(argv, stdin: stdin, user: user, tty: tty, out: out, err: err, result: result);

      // ---- route output ----
      final stdoutText = StringBuffer();
      final shown = <OutEvent>[];
      final stderrText = StringBuffer();
      for (final e in events) {
        if (e.stream == 'out' || mergeErr) {
          stdoutText.write(e.text);
          if (tty) shown.add(e.stream == 'err' ? OutEvent('out', e.text, 'err') : e);
        } else if (errTarget != null) {
          stderrText.write(e.text);
        } else {
          shown.add(e);
        }
      }
      if (errTarget != null) {
        try {
          if (errTarget.path != '/dev/null') {
            vfs.writeFile(errTarget.path, stderrText.toString(), state.cwd, shellUser, append: errTarget.append);
          }
        } on FsError catch (e) {
          shown.add(OutEvent('err', 'bash: ${errTarget.path}: ${e.message}\n'));
        }
      }
      if (outTarget != null) {
        try {
          vfs.writeFile(outTarget.path, stdoutText.toString(), state.cwd, shellUser, append: true);
        } on FsError catch (e) {
          shown.add(OutEvent('err', 'bash: ${outTarget.path}: ${e.message}\n'));
          code = 1;
        }
      }
      result.events.addAll(shown);
      stdin = outTarget != null || isLast ? '' : stdoutText.toString();
    }
    return code;
  }

  List<String>? _prepareSudo(List<String> args, Out out, Err err) {
    final me = player;
    if (!me.groups.contains('sudo')) {
      err('${me.name} is not in the sudoers file. This incident will be reported.');
      return null;
    }
    if (args.isEmpty) {
      err('usage: sudo COMMAND [ARGS...]');
      return null;
    }
    if (args[0] == '-l') {
      out('User ${me.name} may run the following commands on $hostName:\n    (ALL : ALL) ALL\n');
      return null;
    }
    if (['-i', '-s', 'su', 'bash', 'sh', '-u'].contains(args[0])) {
      err('sudo: interactive root shells are disabled in this simulation.');
      err('Put sudo in front of each command that needs root, e.g.  sudo cat /etc/shadow');
      return null;
    }
    if (!sudoNoticeShown) {
      sudoNoticeShown = true;
      out('[sudo] Simulated: no password is asked for in this training environment.\n', 'sys');
      out('       Real sudo would prompt for your password and log this command.\n', 'sys');
    }
    return args;
  }

  int _exec(List<String> argv,
      {required String stdin,
      required User user,
      required bool tty,
      required Out out,
      required Err err,
      required RunResult result}) {
    if (argv.isEmpty) return 0;
    var name = argv[0];
    var args = argv.sublist(1);
    final alias = aliases[name];
    if (alias != null) {
      name = alias[0];
      args = [...alias.sublist(1), ...args];
    }
    final command = commands[name];
    if (command == null) {
      final why = notSimulated[name];
      if (why != null) {
        err('$name: $why');
        return 127;
      }
      err("$name: command not found. Type 'help' to see the commands this simulation supports.");
      return 127;
    }
    final ctx = Ctx(vfs: vfs, shell: this, user: user, tty: tty, env: env(user), result: result);
    try {
      return command.run(IO(name: name, args: args, stdin: stdin, ctx: ctx, out: out, err: err)) ?? 0;
    } on FsError catch (e) {
      err('$name: ${e.message}');
      return 1;
    } on CommandError catch (e) {
      err('$name: ${e.message}');
      return 1;
    } catch (e) {
      err('$name: internal simulation error ($e)');
      return 1;
    }
  }

  /// Applies glob expansion to parsed words.
  List<String> _expand(List<Word> words, User user) {
    final out = <String>[];
    for (final w in words) {
      if (w.glob && hasGlob(w.pattern)) {
        final matches = glob(w.pattern, user);
        if (matches.isNotEmpty) {
          out.addAll(matches);
          continue;
        }
      }
      out.add(w.value);
    }
    return out;
  }

  List<String> glob(String pattern, User user) {
    final absolute = pattern.startsWith('/');
    final parts = pattern.split('/').where((p) => p.isNotEmpty);
    var candidates = [absolute ? '/' : ''];
    String join(String prefix, String name) =>
        prefix.isEmpty ? name : (prefix.endsWith('/') ? '$prefix$name' : '$prefix/$name');
    for (final part in parts) {
      final next = <String>[];
      for (final prefix in candidates) {
        if (!hasGlob(part)) {
          next.add(join(prefix, unescapePattern(part)));
          continue;
        }
        Node dir;
        try {
          dir = vfs.listDir(prefix.isEmpty ? '.' : prefix, state.cwd, user).node!;
        } catch (_) {
          continue;
        }
        final re = globToRegex(part);
        final showHidden = part.startsWith('.');
        for (final name in dir.children!.keys.toList()..sort()) {
          if (name.startsWith('.') && !showHidden) continue;
          if (re.hasMatch(name)) next.add(join(prefix, name));
        }
      }
      candidates = next;
    }
    return candidates.where((p) {
      try {
        vfs.resolve(p, state.cwd, user);
        return true;
      } catch (_) {
        return false;
      }
    }).toList();
  }

  /// Tab completion for the text before the cursor.
  Completion complete(String before) {
    final token = RegExp(r'(\S*)$').firstMatch(before)!.group(1)!;
    final start = before.length - token.length;
    final head = before.substring(0, start);
    final isCommand = head.trim().isEmpty || RegExp(r'(\||;|&&|sudo)\s*$').hasMatch(head);
    if (isCommand && !token.contains('/')) {
      final names = [...commands.keys, ...aliases.keys].where((n) => n.startsWith(token)).toSet().toList()..sort();
      return Completion(start, token, [for (final n in names) (n, false)]);
    }
    var expanded = token;
    if (token == '~' || token.startsWith('~/')) expanded = player.home + token.substring(1);
    final slash = expanded.lastIndexOf('/');
    final dirPart = slash == -1 ? '' : expanded.substring(0, slash + 1);
    final base = slash == -1 ? expanded : expanded.substring(slash + 1);
    Node dir;
    try {
      dir = vfs.listDir(dirPart.isEmpty ? '.' : dirPart, state.cwd, player).node!;
    } catch (_) {
      return Completion(start, token, []);
    }
    final tokenDir = slash == -1 ? '' : token.substring(0, token.lastIndexOf('/') + 1);
    final names = dir.children!.keys
        .where((n) => n.startsWith(base) && (base.startsWith('.') || !n.startsWith('.')))
        .toList()
      ..sort();
    return Completion(start, token, [for (final n in names) ('$tokenDir$n', dir.children![n]!.isDir)]);
  }

  void setCwd(String abs) {
    state.oldpwd = state.cwd;
    state.cwd = abs;
  }
}
