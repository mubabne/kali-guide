// Every supported command, ported from the web game's src/terminal/commands/.
// Each is a handler operating on the virtual filesystem; nothing matches
// whole command strings.
import 'dart:convert';
import 'dart:math' as math;

import 'docs.dart';
import 'parser.dart' show escapeRegex, globToRegex;
import 'shell.dart';
import 'vfs.dart';

typedef Out = void Function(String text, [String? cls]);
typedef Err = void Function(String text);

class Ctx {
  Ctx({
    required this.vfs,
    required this.shell,
    required this.user,
    required this.tty,
    required this.env,
    required this.result,
  });
  final VFS vfs;
  final Shell shell;
  final User user;
  final bool tty;
  final Map<String, String> env;
  final RunResult result;

  String get cwd => shell.state.cwd;
  Resolved resolve(String p, {bool allowMissing = false}) =>
      vfs.resolve(p, shell.state.cwd, user, allowMissing: allowMissing);
  String readFile(String p) => vfs.readFile(p, shell.state.cwd, user);
  String abs(String p) => absolutePath(p, shell.state.cwd);
}

class IO {
  IO({required this.name, required this.args, required this.stdin, required this.ctx, required this.out, required this.err});
  final String name;
  final List<String> args;
  final String stdin;
  final Ctx ctx;
  final Out out;
  final Err err;
}

class UsageError implements Exception {
  UsageError(this.message);
  final String message;
}

class Cmd {
  const Cmd(this._run);
  final int? Function(IO io) _run;

  /// UsageError becomes a clean error message with exit code 2.
  int? run(IO io) {
    try {
      return _run(io);
    } on UsageError catch (e) {
      io.err(e.message);
      return 2;
    }
  }
}

// ---------------------------------------------------------------- helpers

class Flags {
  final Map<String, Object> _m = {};
  bool has(String k) => _m.containsKey(k);
  bool on(String k) => _m[k] != null;
  String? str(String k) => _m[k] is String ? _m[k] as String : null;
  void set(String k, Object v) => _m[k] = v;
  Object? operator [](String k) => _m[k];
}

/// Minimal getopt: combined flags (-la), attached values (-n5), separate
/// values (-n 5), "--" to end options, and "-5" numbers when [numeric].
(Flags, List<String>) parseFlags(
  String cmd,
  List<String> args, {
  String bool = '',
  String value = '',
  bool numeric = false,
  bool stopAtFirst = false,
  Map<String, String> long = const {},
}) {
  final flags = Flags();
  final rest = <String>[];
  var done = false;
  for (var i = 0; i < args.length; i++) {
    final a = args[i];
    if (done || a == '-' || !a.startsWith('-') || a.length == 1) {
      rest.add(a);
      if (stopAtFirst) done = true;
      continue;
    }
    if (a == '--') {
      done = true;
      continue;
    }
    if (a.startsWith('--')) {
      final parts = a.substring(2).split('=');
      final name = parts[0];
      final attached = parts.length > 1 ? parts[1] : null;
      final mapped = long[name];
      if (mapped == null) throw UsageError("$cmd: unrecognized option '$a'");
      if (value.contains(mapped)) {
        final v = attached ?? (i + 1 < args.length ? args[++i] : null);
        if (v == null) throw UsageError("$cmd: option '--$name' requires an argument");
        flags.set(mapped, v);
      } else {
        flags.set(mapped, true);
      }
      continue;
    }
    if (numeric && RegExp(r'^-\d+$').hasMatch(a)) {
      flags.set('n', a.substring(1));
      continue;
    }
    for (var j = 1; j < a.length; j++) {
      final ch = a[j];
      if (bool.contains(ch)) {
        flags.set(ch, true);
      } else if (value.contains(ch)) {
        String? v = a.substring(j + 1);
        if (v.isEmpty) v = i + 1 < args.length ? args[++i] : null;
        if (v == null) throw UsageError("$cmd: option requires an argument -- '$ch'");
        flags.set(ch, v);
        break;
      } else {
        throw UsageError("$cmd: invalid option -- '$ch'\nTry 'help $cmd' for usage.");
      }
    }
  }
  return (flags, rest);
}

List<String> toLines(String text) {
  if (text.isEmpty) return [];
  final lines = text.split('\n');
  if (lines.last.isEmpty) lines.removeLast();
  return lines;
}

String fromLines(List<String> lines) => lines.isEmpty ? '' : '${lines.join('\n')}\n';

/// JavaScript parseInt: leading digits (with sign), else null.
int? jsParseInt(String s) {
  final m = RegExp(r'^\s*([+-]?\d+)').firstMatch(s);
  return m == null ? null : int.parse(m.group(1)!);
}

double? jsParseFloat(String s) {
  final m = RegExp(r'^\s*([+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)').firstMatch(s);
  return m == null ? null : double.parse(m.group(1)!);
}

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/// "2026-03-12 16:20:05" -> "Mar 12 16:20" (ls -l style)
String lsDate(String ts) {
  final parts = ts.split(' ');
  final d = parts[0].split('-').map(int.parse).toList();
  return '${_months[d[1] - 1]} ${'${d[2]}'.padLeft(2)} ${parts[1].substring(0, 5)}';
}

/// "2026-03-12 16:20:05" -> "Thu Mar 12 16:20:05 UTC 2026" (date style)
String longDate(String ts) {
  final parts = ts.split(' ');
  final d = parts[0].split('-').map(int.parse).toList();
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  final dow = days[DateTime.utc(d[0], d[1], d[2]).weekday - 1];
  return '$dow ${_months[d[1] - 1]} ${'${d[2]}'.padLeft(2)} ${parts[1]} UTC ${d[0]}';
}

String _num(double v) => v == v.truncateToDouble() ? '${v.toInt()}' : '$v';

String humanSize(int n) {
  if (n < 1024) return '$n';
  const units = ['K', 'M', 'G', 'T'];
  var v = n.toDouble();
  var u = -1;
  do {
    v /= 1024;
    u++;
  } while (v >= 1024 && u < units.length - 1);
  final shown = v < 10 ? (v * 10).ceil() / 10 : v.ceilToDouble();
  return '${_num(shown)}${units[u]}';
}

const _shift = {'u': 6, 'g': 3, 'o': 0};

/// Parses a chmod-style mode. Returns the new mode, or null if invalid.
int? applyMode(String spec, int current, [bool isDir = false]) {
  if (RegExp(r'^[0-7]{1,4}$').hasMatch(spec)) return int.parse(spec, radix: 8);
  var mode = current;
  for (final clause in spec.split(',')) {
    final m = RegExp(r'^([ugoa]*)([+\-=])([rwxXst]*)$').firstMatch(clause);
    if (m == null) return null;
    final who = m.group(1)!.isEmpty || m.group(1)!.contains('a') ? 'ugo' : m.group(1)!;
    final perms = m.group(3)!;
    var bits = 0;
    for (final p in perms.split('')) {
      if (p == 'r') bits |= 4;
      if (p == 'w') bits |= 2;
      if (p == 'x') bits |= 1;
      if (p == 'X' && (isDir || current & 0x49 != 0)) bits |= 1;
    }
    var special = 0;
    if (perms.contains('t')) special |= 0x200;
    if (perms.contains('s')) {
      if (who.contains('u')) special |= 0x800;
      if (who.contains('g')) special |= 0x400;
    }
    var mask = 0;
    for (final w in who.split('')) {
      mask |= bits << _shift[w]!;
    }
    switch (m.group(2)) {
      case '+':
        mode |= mask | special;
      case '-':
        mode &= ~(mask | special);
      default:
        var clear = 0;
        for (final w in who.split('')) {
          clear |= 7 << _shift[w]!;
        }
        mode = (mode & ~clear) | mask | special;
    }
  }
  return mode;
}

String padLeft(Object s, int n) => '$s'.padLeft(n);

/// Stable sort (Dart's List.sort is not guaranteed stable; JavaScript's is).
void stableSort<T>(List<T> list, int Function(T a, T b) cmp) {
  final indexed = [for (var i = 0; i < list.length; i++) (i, list[i])];
  indexed.sort((a, b) {
    final c = cmp(a.$2, b.$2);
    return c != 0 ? c : a.$1.compareTo(b.$1);
  });
  for (var i = 0; i < list.length; i++) {
    list[i] = indexed[i].$2;
  }
}

/// Reads each named file (or stdin when none) and calls [onText].
int eachInput(String cmd, List<String> files, IO io, void Function(String text, String name) onText) {
  var code = 0;
  if (files.isEmpty) {
    onText(io.stdin, '(standard input)');
    return code;
  }
  for (final f in files) {
    if (f == '-') {
      onText(io.stdin, '(standard input)');
      continue;
    }
    try {
      onText(io.ctx.readFile(f), f);
    } on FsError catch (e) {
      io.err('$cmd: $f: ${e.message}');
      code = 1;
    }
  }
  return code;
}

// ---------------------------------------------------------------- navigation

final pwd = Cmd((io) {
  io.out('${io.ctx.cwd}\n');
  return 0;
});

final cd = Cmd((io) {
  final (_, rest) = parseFlags('cd', io.args);
  final ctx = io.ctx;
  if (rest.length > 1) {
    io.err('cd: too many arguments');
    return 1;
  }
  var target = rest.isNotEmpty ? rest[0] : ctx.shell.player.home;
  if (target == '-') {
    final old = ctx.shell.state.oldpwd;
    if (old == null || old.isEmpty) {
      io.err('cd: OLDPWD not set');
      return 1;
    }
    target = old;
    io.out('$target\n');
  }
  try {
    final r = ctx.resolve(target);
    if (!r.node!.isDir) throw FsError('ENOTDIR');
    if (!ctx.vfs.can(ctx.user, r.node!, 1)) throw FsError('EACCES');
    ctx.shell.setCwd(r.abs);
  } on FsError catch (e) {
    io.err('cd: $target: ${e.message}');
    return 1;
  }
  return 0;
});

List<String> _sortNames(List<String> names) {
  String key(String n) => n.replaceFirst(RegExp(r'^\.+'), '').toLowerCase();
  stableSort<String>(names, (a, b) {
    final c = key(a).compareTo(key(b));
    return c != 0 ? c : a.compareTo(b);
  });
  return names;
}

String? classFor(Node node) {
  if (node.isDir) return node.mode & 2 != 0 ? 'dir-world' : 'dir';
  if (node.mode & 0x49 != 0) return 'exec';
  return null;
}

int _linkCount(Node node) {
  if (!node.isDir) return 1;
  return 2 + node.children!.values.where((c) => c.isDir).length;
}

class _Entry {
  _Entry(this.name, this.node);
  final String name;
  final Node node;
}

final ls = Cmd((io) {
  final (flags, rest) = parseFlags('ls', io.args, bool: 'lahAd1');
  final ctx = io.ctx;
  if (flags.on('A') && !flags.has('a')) flags.set('a', 'almost');
  final targets = rest.isNotEmpty ? rest : ['.'];
  var code = 0;
  final files = <_Entry>[];
  final dirs = <(String, Resolved)>[];
  for (final t in targets) {
    try {
      final r = ctx.resolve(t);
      if (r.node!.isDir && !flags.on('d')) {
        dirs.add((t, r));
      } else {
        files.add(_Entry(t, r.node!));
      }
    } on FsError catch (e) {
      io.err("ls: cannot access '$t': ${e.message}");
      code = 2;
    }
  }

  void print(List<_Entry> entries) {
    if (flags.on('l')) {
      final rows = [
        for (final e in entries)
          (
            mode: modeString(e.node),
            links: '${_linkCount(e.node)}',
            owner: e.node.owner,
            group: e.node.group,
            size: flags.on('h') ? humanSize(fileSize(e.node)) : '${fileSize(e.node)}',
            date: lsDate(e.node.mtime),
            e: e,
          ),
      ];
      int w(String Function(dynamic r) f) => rows.fold(0, (m, r) => math.max(m, f(r).length));
      final wl = w((r) => r.links), wo = w((r) => r.owner), wg = w((r) => r.group), ws = w((r) => r.size);
      for (final r in rows) {
        io.out('${r.mode} ${padLeft(r.links, wl)} ${r.owner.padRight(wo)} ${r.group.padRight(wg)} ${padLeft(r.size, ws)} ${r.date} ');
        io.out(r.e.name, classFor(r.e.node));
        io.out('\n');
      }
    } else if (ctx.tty && !flags.on('1')) {
      for (var i = 0; i < entries.length; i++) {
        if (i > 0) io.out('  ');
        io.out(entries[i].name, classFor(entries[i].node));
      }
      if (entries.isNotEmpty) io.out('\n');
    } else {
      for (final e in entries) {
        io.out('${e.name}\n');
      }
    }
  }

  if (files.isNotEmpty) print(files);
  final showHeaders = targets.length > 1;
  for (var i = 0; i < dirs.length; i++) {
    final (label, r) = dirs[i];
    if (files.isNotEmpty || i > 0) io.out('\n');
    if (showHeaders) io.out('$label:\n');
    final node = r.node!;
    if (!ctx.vfs.can(ctx.user, node, 4)) {
      io.err("ls: cannot open directory '$label': Permission denied");
      code = 2;
      continue;
    }
    var names = node.children!.keys.toList();
    if (!flags.has('a')) names = names.where((n) => !n.startsWith('.')).toList();
    names = _sortNames(names);
    final entries = [for (final n in names) _Entry(n, node.children![n]!)];
    if (flags['a'] == true) {
      final parent = r.parent ?? node;
      entries.insertAll(0, [_Entry('.', node), _Entry('..', parent)]);
    }
    if (flags.on('l')) {
      final blocks = entries.fold<int>(0, (s, e) => s + (fileSize(e.node) / 4096).ceil() * 4);
      io.out('total $blocks\n');
    }
    print(entries);
  }
  return code;
});

// ---------------------------------------------------------------- files

final cat = Cmd((io) {
  final (flags, rest) = parseFlags('cat', io.args, bool: 'nA');
  var n = 0;
  return eachInput('cat', rest, io, (text, _) {
    if (!flags.on('n')) {
      io.out(text);
      return;
    }
    io.out(fromLines([for (final l in toLines(text)) '${'${++n}'.padLeft(6)}\t$l']));
  });
});

Cmd _headTail(String which) => Cmd((io) {
      final (flags, rest) = parseFlags(which, io.args, value: 'n', numeric: true, bool: 'qv');
      final spec = flags.str('n') ?? '10';
      final fromStart = which == 'tail' && spec.startsWith('+');
      final count = jsParseInt(spec.replaceFirst(RegExp(r'^[+-]'), ''));
      if (count == null) {
        io.err("$which: invalid number of lines: '$spec'");
        return 1;
      }
      final multi = rest.length > 1;
      var first = true;
      return eachInput(which, rest, io, (text, name) {
        final lines = toLines(text);
        List<String> pick;
        if (which == 'head') {
          pick = lines.take(count).toList();
        } else if (fromStart) {
          pick = lines.skip(math.max(count - 1, 0)).toList();
        } else {
          pick = count == 0 ? [] : lines.skip(math.max(lines.length - count, 0)).toList();
        }
        if (multi && !flags.on('q')) io.out('${first ? '' : '\n'}==> $name <==\n');
        first = false;
        io.out(fromLines(pick));
      });
    });

final head = _headTail('head');
final tail = _headTail('tail');

final echo = Cmd((io) {
  final args = io.args;
  var i = 0;
  var newline = true;
  var escapes = false;
  while (i < args.length && RegExp(r'^-[neE]+$').hasMatch(args[i])) {
    if (args[i].contains('n')) newline = false;
    if (args[i].contains('e')) escapes = true;
    i++;
  }
  var text = args.skip(i).join(' ');
  if (escapes) text = text.replaceAll(r'\n', '\n').replaceAll(r'\t', '\t').replaceAll(r'\\', '\\');
  io.out(text + (newline ? '\n' : ''));
  return 0;
});

String _describe(String name, String target, FsError e) {
  if (name == 'mkdir') return "cannot create directory '$target': ${e.message}";
  if (name == 'rm') {
    if (e.code == 'EISDIR') return "cannot remove '$target': Is a directory (use rm -r)";
    return "cannot remove '$target': ${e.message}";
  }
  if (name == 'touch') return "cannot touch '$target': ${e.message}";
  return '$target: ${e.message}';
}

Cmd _fsCommand(String name, String bool, void Function(Ctx ctx, String target, Flags flags) action) => Cmd((io) {
      final (flags, rest) = parseFlags(name, io.args, bool: bool);
      if (rest.isEmpty) {
        io.err("$name: missing operand\nTry 'help $name' for usage.");
        return 1;
      }
      var code = 0;
      for (final target in rest) {
        try {
          action(io.ctx, target, flags);
        } on FsError catch (e) {
          if (flags.on('f') && e.code == 'ENOENT') continue;
          io.err('$name: ${_describe(name, target, e)}');
          code = 1;
        }
      }
      return code;
    });

final touch = _fsCommand('touch', '', (ctx, t, _) => ctx.vfs.touch(t, ctx.cwd, ctx.user));
final mkdir = _fsCommand('mkdir', 'pv', (ctx, t, f) => ctx.vfs.mkdir(t, ctx.cwd, ctx.user, parents: f.on('p')));
final rm = _fsCommand('rm', 'rRfiv', (ctx, t, f) {
  final abs = ctx.abs(t);
  // allowed in Linux, but it leaves the shell in a deleted folder; keep beginners safe
  if (abs == ctx.cwd || ctx.cwd.startsWith('$abs/')) throw FsError('EPERM');
  ctx.vfs.remove(t, ctx.cwd, ctx.user, recursive: f.on('r') || f.on('R'));
});

Cmd _twoPath(String name, void Function(Ctx ctx, String s, String d) action) => Cmd((io) {
      final (_, rest) = parseFlags(name, io.args, bool: 'fivp');
      if (rest.length < 2) {
        io.err("$name: missing destination file operand\nTry 'help $name' for usage.");
        return 1;
      }
      final dest = rest.last;
      var code = 0;
      for (final src in rest.sublist(0, rest.length - 1)) {
        try {
          action(io.ctx, src, dest);
        } on FsError catch (e) {
          io.err("$name: cannot ${name == 'cp' ? 'copy' : 'move'} '$src': ${e.message}");
          code = 1;
        } on CommandError catch (e) {
          io.err('$name: ${e.message}');
          code = 1;
        }
      }
      return code;
    });

final cp = _twoPath('cp', (ctx, s, d) => ctx.vfs.copy(s, d, ctx.cwd, ctx.user));
final mv = _twoPath('mv', (ctx, s, d) {
  final abs = ctx.abs(s);
  if (abs == ctx.cwd || ctx.cwd.startsWith('$abs/')) throw FsError('EPERM');
  ctx.vfs.move(s, d, ctx.cwd, ctx.user);
});

// ---------------------------------------------------------------- grep

/// GNU basic regex: bare | ( ) { } + ? are literal; their backslashed forms are special.
String _basicToJs(String p) {
  const special = '|(){}+?';
  final s = StringBuffer();
  for (var i = 0; i < p.length; i++) {
    final c = p[i];
    if (c == '\\' && i + 1 < p.length) {
      final n = p[++i];
      s.write(special.contains(n) ? n : '\\$n');
    } else if (special.contains(c)) {
      s.write('\\$c');
    } else {
      s.write(c);
    }
  }
  return s.toString();
}

RegExp _buildRegex(String pattern, Flags flags) {
  var source = flags.on('F') ? escapeRegex(pattern) : pattern;
  if (!flags.on('F') && !flags.on('E')) source = _basicToJs(pattern);
  if (flags.on('w')) source = '(?<![A-Za-z0-9_])(?:$source)(?![A-Za-z0-9_])';
  if (flags.on('x')) source = '^(?:$source)\$';
  try {
    return RegExp(source, caseSensitive: !flags.on('i'));
  } on FormatException {
    return RegExp(escapeRegex(pattern), caseSensitive: !flags.on('i'));
  }
}

void _walkFiles(Ctx ctx, String path, Err err, List<String> files) {
  Resolved r;
  try {
    r = ctx.resolve(path);
  } on FsError catch (e) {
    err('grep: $path: ${e.message}');
    return;
  }
  final node = r.node!;
  if (node.isFile) {
    files.add(path);
    return;
  }
  if (!ctx.vfs.can(ctx.user, node, 4) || !ctx.vfs.can(ctx.user, node, 1)) {
    err('grep: $path: Permission denied');
    return;
  }
  for (final name in node.children!.keys.toList()..sort()) {
    _walkFiles(ctx, path.endsWith('/') ? '$path$name' : '$path/$name', err, files);
  }
}

final grep = Cmd((io) {
  final ctx = io.ctx;
  final out = io.out;
  final (flags, rest) = parseFlags('grep', io.args, bool: 'ivcnrRlLhHwxEFoqs', value: 'em', long: {
    'count': 'c',
    'ignore-case': 'i',
    'invert-match': 'v',
    'recursive': 'r',
    'line-number': 'n',
    'color': 'C',
    'colour': 'C',
  });
  var pattern = flags.str('e');
  if (pattern == null && rest.isNotEmpty) pattern = rest.removeAt(0);
  if (pattern == null) {
    io.err("usage: grep [OPTION]... PATTERNS [FILE]...\nTry 'help grep' for more information.");
    return 2;
  }
  final re = _buildRegex(pattern, flags);
  final recursive = flags.on('r') || flags.on('R');
  var files = rest;
  var code = 0;

  if (recursive) {
    final list = <String>[];
    for (final p in files.isNotEmpty ? files : ['.']) {
      _walkFiles(ctx, p, io.err, list);
    }
    files = list;
  } else {
    // directories are reported, not searched
    files = files.where((f) {
      try {
        if (f != '-' && ctx.resolve(f).node!.isDir) {
          io.err('grep: $f: Is a directory');
          code = 2;
          return false;
        }
      } on FsError {
        // reported by eachInput
      }
      return true;
    }).toList();
  }

  final showName = !flags.on('h') && (flags.on('H') || files.length > 1 || recursive);
  final maxCount = flags.str('m') != null ? (jsParseInt(flags.str('m')!) ?? 0) : null;
  var matchedAny = false;
  final invert = flags.on('v');

  void name(String n) {
    out(n, 'fname');
    out(':', 'muted');
  }

  final ioCode = eachInput('grep', files, io, (text, fname) {
    var count = 0;
    final lines = toLines(text);
    for (var i = 0; i < lines.length && (maxCount == null || count < maxCount); i++) {
      final line = lines[i];
      final hit = re.hasMatch(line);
      if (hit == invert) continue;
      count++;
      matchedAny = true;
      if (flags.on('c') || flags.on('l') || flags.on('L') || flags.on('q')) continue;
      if (showName) name(fname);
      if (flags.on('n')) {
        out('${i + 1}', 'lnum');
        out(':', 'muted');
      }
      if (flags.on('o') && !invert) {
        final parts = re.allMatches(line).map((m) => m.group(0)!).where((p) => p.isNotEmpty).toList();
        for (var k = 0; k < parts.length; k++) {
          if (k > 0 && showName) name(fname);
          out(parts[k], 'match');
          out('\n');
        }
        continue;
      }
      if (invert || !ctx.tty) {
        out('$line\n');
      } else {
        // highlight matches when printing to the screen
        var last = 0;
        for (final m in re.allMatches(line)) {
          if (m.group(0)!.isEmpty) continue;
          out(line.substring(last, m.start));
          out(m.group(0)!, 'match');
          last = m.end;
        }
        out('${line.substring(last)}\n');
      }
    }
    if (flags.on('c')) {
      if (showName) name(fname);
      out('$count\n');
    }
    if (flags.on('l') && count > 0) out('$fname\n', 'fname');
    if (flags.on('L') && count == 0) out('$fname\n', 'fname');
  });

  if (ioCode != 0 || code != 0) return 2;
  return matchedAny ? 0 : 1;
});

// ---------------------------------------------------------------- wc

final wc = Cmd((io) {
  final (flags, rest) = parseFlags('wc', io.args, bool: 'lwcm');
  final any = flags.on('l') || flags.on('w') || flags.on('c') || flags.on('m');
  bool want(String k) => any ? flags.on(k) : (k == 'l' || k == 'w' || k == 'c');
  final rows = <(Map<String, int>, String)>[];
  final total = {'l': 0, 'w': 0, 'c': 0};
  final code = eachInput('wc', rest, io, (text, name) {
    final counts = {
      'l': '\n'.allMatches(text).length,
      'w': text.split(RegExp(r'\s+')).where((s) => s.isNotEmpty).length,
      'c': utf8.encode(text).length,
    };
    for (final k in ['l', 'w', 'c']) {
      total[k] = total[k]! + counts[k]!;
    }
    rows.add((counts, rest.isNotEmpty ? name : ''));
  });
  if (rest.length > 1) rows.add((total, 'total'));
  final keys = ['l', 'w', if (want('c') || want('m')) 'c'].where((k) => want(k) || (k == 'c' && want('m'))).toList();
  final single = rows.length == 1 && keys.length == 1 && rest.isEmpty;
  var width = 1;
  if (!single) {
    for (final r in rows) {
      for (final k in keys) {
        width = math.max(width, '${r.$1[k]}'.length);
      }
    }
  }
  for (final r in rows) {
    final nums = keys.map((k) => padLeft(r.$1[k]!, width)).join(' ');
    io.out('$nums${r.$2.isNotEmpty ? ' ${r.$2}' : ''}\n');
  }
  return code;
});

// ---------------------------------------------------------------- sort

String _fieldKey(String line, String? k, String? sep) {
  if (k == null) return line;
  final n = jsParseInt(k) ?? 1;
  if (sep != null) return line.split(sep).skip(math.max(n - 1, 0)).join(sep);
  final fields = line.trim().split(RegExp(r'\s+'));
  return fields.skip(math.max(n - 1, 0)).join(' ');
}

final sort = Cmd((io) {
  final (flags, rest) = parseFlags('sort', io.args, bool: 'rnufb', value: 'kt');
  var all = <String>[];
  final code = eachInput('sort', rest, io, (text, _) => all.addAll(toLines(text)));
  String key(String l) {
    final s = _fieldKey(l, flags.str('k'), flags.str('t'));
    return flags.on('f') ? s.toLowerCase() : s;
  }

  int cmp(String a, String b) {
    if (flags.on('n')) {
      final na = jsParseFloat(key(a)) ?? 0, nb = jsParseFloat(key(b)) ?? 0;
      final d = na.compareTo(nb);
      return d != 0 ? d : a.compareTo(b);
    }
    return key(a).compareTo(key(b));
  }

  stableSort(all, cmp);
  if (flags.on('r')) all = all.reversed.toList();
  if (flags.on('u')) {
    final src = all;
    all = [
      for (var i = 0; i < src.length; i++)
        if (i == 0 || cmp(src[i - 1], src[i]) != 0) src[i],
    ];
  }
  io.out(fromLines(all));
  return code;
});

// ---------------------------------------------------------------- uniq

final uniq = Cmd((io) {
  final (flags, rest) = parseFlags('uniq', io.args, bool: 'cdui');
  var lines = <String>[];
  final code = eachInput('uniq', rest.take(1).toList(), io, (text, _) => lines = toLines(text));
  final groups = <(String, int)>[];
  for (final l in lines) {
    if (groups.isNotEmpty) {
      final prev = groups.last;
      final same = flags.on('i') ? prev.$1.toLowerCase() == l.toLowerCase() : prev.$1 == l;
      if (same) {
        groups[groups.length - 1] = (prev.$1, prev.$2 + 1);
        continue;
      }
    }
    groups.add((l, 1));
  }
  for (final (line, count) in groups) {
    if (flags.on('d') && count < 2) continue;
    if (flags.on('u') && count > 1) continue;
    io.out('${flags.on('c') ? '${padLeft(count, 7)} ' : ''}$line\n');
  }
  return code;
});

// ---------------------------------------------------------------- cut

bool Function(int)? _parseList(String spec) {
  final ranges = <(int, double)>[];
  for (final part in spec.split(',')) {
    final m = RegExp(r'^(\d*)(-?)(\d*)$').firstMatch(part);
    if (m == null || (m.group(1)!.isEmpty && m.group(3)!.isEmpty)) return null;
    final from = m.group(1)!.isNotEmpty ? int.parse(m.group(1)!) : 1;
    final to = m.group(2)!.isNotEmpty
        ? (m.group(3)!.isNotEmpty ? double.parse(m.group(3)!) : double.infinity)
        : from.toDouble();
    if (from < 1) return null;
    ranges.add((from, to));
  }
  return (n) => ranges.any((r) => n >= r.$1 && n <= r.$2);
}

final cut = Cmd((io) {
  final (flags, rest) = parseFlags('cut', io.args, value: 'dfc', bool: 's');
  final listSpec = flags.str('f') ?? flags.str('c');
  if (listSpec == null) {
    io.err('cut: you must specify a list of fields (-f) or characters (-c)');
    return 1;
  }
  final pick = _parseList(listSpec);
  if (pick == null) {
    io.err("cut: invalid field list: '$listSpec'");
    return 1;
  }
  final delim = flags.str('d') ?? '\t';
  if (flags.has('d') && delim.length != 1) {
    io.err('cut: the delimiter must be a single character');
    return 1;
  }
  return eachInput('cut', rest, io, (text, _) {
    final out = <String>[];
    for (final line in toLines(text)) {
      if (flags.has('c')) {
        final chars = line.runes.map(String.fromCharCode).toList();
        out.add([for (var i = 0; i < chars.length; i++) if (pick(i + 1)) chars[i]].join());
        continue;
      }
      if (!line.contains(delim)) {
        if (!flags.on('s')) out.add(line);
        continue;
      }
      final parts = line.split(delim);
      out.add([for (var i = 0; i < parts.length; i++) if (pick(i + 1)) parts[i]].join(delim));
    }
    io.out(fromLines(out));
  });
});

// ---------------------------------------------------------------- find

const _valueTests = {'-name', '-iname', '-type', '-perm', '-user', '-group', '-maxdepth', '-mindepth', '-path'};
const _flagTests = {'-empty', '-print', '-readable', '-writable'};

class _Test {
  _Test(this.test, this.value, this.negate);
  final String test;
  final Object? value;
  final bool negate;
}

class _FindError implements Exception {
  _FindError(this.message);
  final String message;
}

(String kind, int mode)? _parsePerm(String spec) {
  var kind = 'exact';
  var s = spec;
  if (s.startsWith('-')) {
    kind = 'all';
    s = s.substring(1);
  } else if (s.startsWith('/')) {
    kind = 'any';
    s = s.substring(1);
  }
  final mode = applyMode(s, 0);
  return mode == null ? null : (kind, mode);
}

bool _matches(Ctx ctx, _Test t, Node node, String name, String path) {
  switch (t.test) {
    case '-name':
      return (t.value as RegExp).hasMatch(name);
    case '-iname':
      return (t.value as RegExp).hasMatch(name.toLowerCase());
    case '-path':
      return RegExp((t.value as RegExp).pattern.replaceAll('[^/]*', '.*')).hasMatch(path);
    case '-type':
      return (t.value == 'd') == node.isDir;
    case '-user':
      return node.owner == t.value;
    case '-group':
      return node.group == t.value;
    case '-empty':
      return node.isDir ? node.children!.isEmpty : (node.size ?? (node.content ?? '').length) == 0;
    case '-readable':
      return ctx.vfs.can(ctx.user, node, 4);
    case '-writable':
      return ctx.vfs.can(ctx.user, node, 2);
    case '-perm':
      final m = node.mode & 0xFFF;
      final (kind, mode) = t.value as (String, int);
      if (kind == 'exact') return m == mode;
      if (kind == 'all') return (m & mode) == mode;
      return mode == 0 || (m & mode) != 0;
    default:
      return true;
  }
}

final find = Cmd((io) {
  final args = io.args;
  final ctx = io.ctx;
  final paths = <String>[];
  final tests = <_Test>[];
  var maxdepth = 1 << 30;
  var mindepth = 0;
  try {
    var i = 0;
    while (i < args.length && !args[i].startsWith('-') && args[i] != '!' && args[i] != '(') {
      paths.add(args[i++]);
    }
    var negate = false;
    for (; i < args.length; i++) {
      final a = args[i];
      if (a == '!' || a == '-not') {
        negate = !negate;
        continue;
      }
      if (a == '-a' || a == '-and') continue;
      if (a == '-o' || a == '-or' || a == '(' || a == ')') {
        throw _FindError("find: '$a' is not supported in this simulation (tests are always combined with AND)");
      }
      if (_flagTests.contains(a)) {
        if (a != '-print') tests.add(_Test(a, null, negate));
        negate = false;
        continue;
      }
      if (!_valueTests.contains(a)) {
        if (a.startsWith('-')) throw _FindError("find: unknown predicate '$a'\nTry 'help find' for the supported tests.");
        throw _FindError("find: paths must precede expression: '$a'");
      }
      if (i + 1 >= args.length) throw _FindError("find: missing argument to '$a'");
      final v = args[++i];
      if (a == '-maxdepth' || a == '-mindepth') {
        final n = jsParseInt(v);
        if (n == null || n < 0) throw _FindError("find: invalid argument '$v' to '$a'");
        if (a == '-maxdepth') {
          maxdepth = n;
        } else {
          mindepth = n;
        }
        continue;
      }
      if (a == '-type' && !['f', 'd'].contains(v)) {
        throw _FindError('find: unknown argument to -type: $v (this simulation has f and d)');
      }
      Object value = v;
      if (a == '-perm') {
        final perm = _parsePerm(v);
        if (perm == null) throw _FindError("find: invalid mode '$v'");
        value = perm;
      }
      if (a == '-name' || a == '-path') value = globToRegex(v);
      if (a == '-iname') value = globToRegex(v.toLowerCase());
      tests.add(_Test(a, value, negate));
      negate = false;
    }
  } on _FindError catch (e) {
    io.err(e.message);
    return 1;
  }
  if (paths.isEmpty) paths.add('.');
  var code = 0;

  void visit(String path, Node node, String name, int depth) {
    if (depth >= mindepth && tests.every((t) => _matches(ctx, t, node, name, path) != t.negate)) {
      io.out('$path\n', node.isDir ? 'dir' : null);
    }
    if (!node.isDir || depth >= maxdepth) return;
    if (!ctx.vfs.can(ctx.user, node, 4) || !ctx.vfs.can(ctx.user, node, 1)) {
      io.err("find: '$path': Permission denied");
      code = 1;
      return;
    }
    for (final child in node.children!.keys.toList()..sort()) {
      final childPath = path.endsWith('/') ? '$path$child' : '$path/$child';
      visit(childPath, node.children![child]!, child, depth + 1);
    }
  }

  for (final p in paths) {
    Resolved r;
    try {
      r = ctx.resolve(p);
    } on FsError catch (e) {
      io.err("find: '$p': ${e.message}");
      code = 1;
      continue;
    }
    visit(p, r.node!, r.name, 0);
  }
  return code;
});

// ---------------------------------------------------------------- stat

String _statFormat(String fmt, Node node, String label, Object uid, Object gid) {
  return fmt.replaceAllMapped(RegExp(r'%(.)', dotAll: true), (m) {
    switch (m.group(1)) {
      case 'a':
        return octal(node.mode, 1).replaceFirst(RegExp(r'^0+(?=\d)'), '');
      case 'A':
        return modeString(node);
      case 'U':
        return node.owner;
      case 'G':
        return node.group;
      case 'u':
        return '$uid';
      case 'g':
        return '$gid';
      case 'n':
        return label;
      case 's':
        return '${fileSize(node)}';
      case 'F':
        return node.isDir ? 'directory' : 'regular file';
      case 'x':
        return node.atime;
      case 'y':
        return node.mtime;
      case 'z':
        return node.ctime;
      case '%':
        return '%';
      default:
        return m.group(0)!;
    }
  });
}

final stat = Cmd((io) {
  final (flags, rest) = parseFlags('stat', io.args, value: 'c', long: {'format': 'c'});
  final ctx = io.ctx;
  if (rest.isEmpty) {
    io.err("stat: missing operand\nTry 'help stat' for usage.");
    return 1;
  }
  final users = ctx.vfs.users();
  final groups = ctx.vfs.groups();
  var code = 0;
  for (final p in rest) {
    Resolved r;
    try {
      r = ctx.resolve(p);
    } on FsError catch (e) {
      io.err("stat: cannot statx '$p': ${e.message}");
      code = 1;
      continue;
    }
    final n = r.node!;
    final Object uid = users[n.owner]?.uid ?? '?';
    final Object gid = groups[n.group]?.gid ?? '?';
    final fmt = flags.str('c');
    if (fmt != null) {
      io.out('${_statFormat(fmt, n, p, uid, gid)}\n');
      continue;
    }
    final size = fileSize(n);
    final type = n.isDir ? 'directory' : 'regular file';
    io.out('  File: $p\n');
    io.out('  Size: ${'$size'.padRight(12)} Blocks: ${'${(size / 512).ceil()}'.padRight(10)} IO Block: 4096   $type\n');
    io.out('Access: (');
    io.out('${octal(n.mode, 4)}/${modeString(n)}', 'hl');
    io.out(')  Uid: (${'$uid'.padLeft(5)}/${n.owner.padLeft(8)})   Gid: (${'$gid'.padLeft(5)}/${n.group.padLeft(8)})\n');
    io.out('Access: ${n.atime}.000000000 +0000\n');
    io.out('Modify: ${n.mtime}.000000000 +0000\n');
    io.out('Change: ${n.ctime}.000000000 +0000\n');
    io.out(' Birth: -\n');
  }
  return code;
});

// ---------------------------------------------------------------- chmod

final chmod = Cmd((io) {
  final ctx = io.ctx;
  // modes like "-w" or "o-rw" look like options, so parse by hand
  var recursive = false;
  final rest = <String>[];
  for (final a in io.args) {
    if (a == '-R' && rest.isEmpty) {
      recursive = true;
    } else {
      rest.add(a);
    }
  }
  if (rest.length < 2) {
    io.err(rest.isNotEmpty ? "chmod: missing operand after '${rest[0]}'" : 'chmod: missing operand');
    io.err("Try 'help chmod' for usage.");
    return 1;
  }
  final spec = rest[0];
  final targets = rest.sublist(1);
  if (applyMode(spec, 0) == null) {
    io.err("chmod: invalid mode: '$spec'");
    return 1;
  }
  var code = 0;
  void apply(String path) {
    Resolved r;
    try {
      r = ctx.resolve(path);
    } on FsError catch (e) {
      io.err("chmod: cannot access '$path': ${e.message}");
      code = 1;
      return;
    }
    final node = r.node!;
    final mode = applyMode(spec, node.mode, node.isDir)!;
    try {
      ctx.vfs.chmod(path, mode, ctx.cwd, ctx.user);
    } on FsError catch (e) {
      io.err("chmod: changing permissions of '$path': ${e.message}");
      if (e.code == 'EPERM' && ctx.user.uid != 0) {
        io.err("  (only the owner, ${node.owner}, or root can change this file's permissions)");
      }
      code = 1;
      return;
    }
    if (recursive && node.isDir) {
      for (final child in node.children!.keys.toList()) {
        apply('${path.replaceFirst(RegExp(r'/$'), '')}/$child');
      }
    }
  }

  for (final t in targets) {
    apply(t);
  }
  return code;
});

// ---------------------------------------------------------------- identity

User? _lookupUser(Ctx ctx, String? name, String cmd, Err err) {
  final u = name != null ? ctx.vfs.user(name) : ctx.user;
  if (u == null) err("$cmd: '$name': no such user");
  return u;
}

final id = Cmd((io) {
  final (flags, rest) = parseFlags('id', io.args, bool: 'ugGn');
  final ctx = io.ctx;
  final u = _lookupUser(ctx, rest.isNotEmpty ? rest[0] : null, 'id', io.err);
  if (u == null) return 1;
  final groups = ctx.vfs.groups();
  Object gid(String g) => groups[g]?.gid ?? '?';
  final names = flags.on('n');
  if (flags.on('u')) {
    io.out('${names ? u.name : u.uid}\n');
  } else if (flags.on('g')) {
    io.out('${names ? u.primaryGroup : u.gid}\n');
  } else if (flags.on('G')) {
    io.out('${u.groups.map((g) => names ? g : gid(g)).join(' ')}\n');
  } else {
    io.out('uid=${u.uid}(${u.name}) gid=${u.gid}(${u.primaryGroup}) groups='
        '${u.groups.map((g) => '${gid(g)}($g)').join(',')}\n');
  }
  return 0;
});

final groupsCmd = Cmd((io) {
  final names = io.args.isNotEmpty ? io.args.cast<String?>() : <String?>[null];
  var code = 0;
  for (final n in names) {
    final u = _lookupUser(io.ctx, n, 'groups', io.err);
    if (u == null) {
      code = 1;
      continue;
    }
    io.out('${n != null ? '$n : ' : ''}${u.groups.join(' ')}\n');
  }
  return code;
});

final whoami = Cmd((io) {
  io.out('${io.ctx.user.name}\n');
  return 0;
});

// ---------------------------------------------------------------- passwd / usermod

const _shadow = '/etc/shadow';

List<List<String>> _shadowEntries(Ctx ctx) =>
    ctx.vfs.readSystemFile(_shadow).split('\n').where((l) => l.isNotEmpty).map((l) => l.split(':')).toList();

void _writeShadow(Ctx ctx, List<List<String>> entries) {
  // Root edits the file through the normal write path so permissions still apply.
  ctx.vfs.writeFile(_shadow, '${entries.map((e) => e.join(':')).join('\n')}\n', '/', ctx.user);
}

String _epochDays(String days) {
  final n = double.tryParse(days.isEmpty ? '0' : days);
  if (n == null) return 'Invalid Date';
  final d = DateTime.fromMillisecondsSinceEpoch((n * 86400000).round(), isUtc: true);
  return d.toIso8601String().substring(0, 10);
}

int _setLock(Ctx ctx, String name, bool lock, String cmd, Out out, Err err) {
  if (ctx.user.uid != 0) {
    err('$cmd: Permission denied.');
    err('  (changing another account needs root, try: sudo $cmd ${lock ? '-l' : '-u'} $name)');
    return 1;
  }
  final entries = _shadowEntries(ctx);
  List<String>? e;
  for (final x in entries) {
    if (x[0] == name) {
      e = x;
      break;
    }
  }
  if (e == null) {
    err("$cmd: user '$name' does not exist");
    return 1;
  }
  if (lock && !e[1].startsWith('!')) e[1] = '!${e[1]}';
  if (!lock && e[1].startsWith('!')) {
    if (e[1] == '!') {
      err('$cmd: unlocking the password would result in a passwordless account.');
      return 1;
    }
    e[1] = e[1].substring(1);
  }
  _writeShadow(ctx, entries);
  if (cmd == 'passwd') out('passwd: password ${lock ? 'changed' : 'unlocked'}.\n');
  if (lock) out('[sim] $name\'s password hash in /etc/shadow now starts with "!", so password logins will fail.\n', 'sys');
  return 0;
}

final passwd = Cmd((io) {
  final (flags, rest) = parseFlags('passwd', io.args, bool: 'luSd');
  final ctx = io.ctx;
  final name = rest.isNotEmpty ? rest[0] : ctx.user.name;
  if (flags.on('l') || flags.on('u')) return _setLock(ctx, name, flags.on('l'), 'passwd', io.out, io.err);
  if (flags.on('S')) {
    if (ctx.user.uid != 0 && name != ctx.user.name) {
      io.err('passwd: Permission denied.');
      return 1;
    }
    List<String>? e;
    for (final x in _shadowEntries(ctx)) {
      if (x[0] == name) e = x;
    }
    if (e == null) {
      io.err("passwd: user '$name' does not exist");
      return 1;
    }
    String f(int i) => i < e!.length ? e[i] : '';
    final status = f(1).startsWith('!') || f(1) == '*' ? 'L' : (f(1).isEmpty ? 'NP' : 'P');
    io.out('$name $status ${_epochDays(f(2))} ${f(3)} ${f(4)} ${f(5)} ${f(6).isEmpty ? -1 : f(6)}\n');
    return 0;
  }
  io.err('passwd: changing passwords interactively is not part of this simulation.');
  io.err('Supported: passwd -S user (status), passwd -l user (lock), passwd -u user (unlock).');
  return 1;
});

final usermod = Cmd((io) {
  final (flags, rest) = parseFlags('usermod', io.args, bool: 'LU');
  if ((!flags.on('L') && !flags.on('U')) || rest.isEmpty) {
    io.err('usage: usermod -L user | usermod -U user   (other usermod options are not simulated)');
    return 2;
  }
  return _setLock(io.ctx, rest[0], flags.on('L'), 'usermod', io.out, io.err);
});

// ---------------------------------------------------------------- misc

const simNotice = 'This is a SIMULATED Linux terminal running on your phone. It does not run Kali Linux\n'
    'or a real shell: commands work on a fictional, built-in filesystem and support a\n'
    'documented subset of real Linux options.';

void renderDoc(String name, Out out) {
  final d = docs[name]!;
  out(name, 'hl');
  out(' - ${d.summary}\n\n');
  out('Usage: ', 'muted');
  out('${d.usage}\n');
  if (d.examples.isNotEmpty) {
    out('\nExamples:\n', 'muted');
    final w = d.examples.fold<int>(0, (m, e) => math.max(m, e.$1.length));
    for (final (c, why) in d.examples) {
      out('  ${c.padRight(w)}', 'cmd');
      out(why.isNotEmpty ? '   # $why\n' : '\n', 'muted');
    }
  }
  if (d.notes != null) out('\nNote: ${d.notes}\n');
}

final help = Cmd((io) {
  final out = io.out;
  if (io.args.isNotEmpty) {
    final name = io.args[0] == 'pipe' ? '|' : io.args[0];
    if (!docs.containsKey(name)) {
      io.err("help: no help topic for '${io.args[0]}'. Type 'help' for the list.");
      return 1;
    }
    renderDoc(name, out);
    return 0;
  }
  out('$simNotice\n\n', 'sys');
  for (final section in guideSections) {
    out('${section.title}\n', 'hl');
    for (final n in section.names) {
      out('  ${n.padRight(9)}', 'cmd');
      out('${docs[n]!.summary.split('. ').first.replaceFirst(RegExp(r'\.$'), '')}\n');
    }
    out('\n');
  }
  out('Type ', 'muted');
  out('help <command>', 'cmd');
  out(' for examples. Tab completes names; ↑/↓ recall history.\n', 'muted');
  out('Shell features: pipes (|), redirects (> >> 2> 2>/dev/null), ; && ||, quotes, * globs, ~ and \$HOME.\n', 'muted');
  return 0;
});

final man = Cmd((io) {
  if (io.args.isEmpty) {
    io.err("What manual page do you want?\nFor example, try 'man ls'.");
    return 1;
  }
  return help.run(io);
});

final clear = Cmd((io) {
  io.ctx.result.clear = true;
  return 0;
});

final history = Cmd((io) {
  final h = io.ctx.shell.state.history;
  final n = io.args.isNotEmpty ? jsParseInt(io.args[0]) : h.length;
  final start = math.max(h.length - (n ?? h.length), 0);
  for (var i = start; i < h.length; i++) {
    io.out('${'${i + 1}'.padLeft(5)}  ${h[i]}\n');
  }
  return 0;
});

final date = Cmd((io) {
  io.out('${longDate(io.ctx.vfs.clock())}\n');
  return 0;
});

final hostname = Cmd((io) {
  io.out('${io.ctx.vfs.readSystemFile('/etc/hostname').trim()}\n');
  return 0;
});

final uname = Cmd((io) {
  final (flags, _) = parseFlags('uname', io.args, bool: 'asnrmo');
  final host = io.ctx.vfs.readSystemFile('/etc/hostname').trim();
  if (flags.on('a')) {
    io.out('Linux $host 6.1.0-sim #1 SMP (simulated kernel) x86_64 GNU/Linux\n');
  } else if (flags.on('n')) {
    io.out('$host\n');
  } else if (flags.on('r')) {
    io.out('6.1.0-sim\n');
  } else {
    io.out('Linux\n');
  }
  return 0;
});

final hint = Cmd((io) {
  final text = io.ctx.shell.hooks.hint?.call();
  if (text == null || text.isEmpty) {
    io.out('No hints available right now.\n', 'muted');
    return 0;
  }
  io.out('Hint: ', 'hl');
  io.out('$text\n', 'sys');
  return 0;
});

final exit = Cmd((io) {
  io.err('exit: this investigation terminal stays open. Use "Reset case" in the menu to start over.');
  return 1;
});

final Map<String, Cmd> commands = {
  'help': help,
  'man': man,
  'pwd': pwd,
  'cd': cd,
  'ls': ls,
  'cat': cat,
  'head': head,
  'tail': tail,
  'grep': grep,
  'wc': wc,
  'sort': sort,
  'uniq': uniq,
  'cut': cut,
  'find': find,
  'stat': stat,
  'id': id,
  'groups': groupsCmd,
  'whoami': whoami,
  'chmod': chmod,
  'passwd': passwd,
  'usermod': usermod,
  'echo': echo,
  'touch': touch,
  'mkdir': mkdir,
  'rm': rm,
  'cp': cp,
  'mv': mv,
  'history': history,
  'clear': clear,
  'date': date,
  'hostname': hostname,
  'uname': uname,
  'hint': hint,
  'exit': exit,
  'logout': exit,
};

const Map<String, List<String>> aliases = {
  'll': ['ls', '-la'],
  'la': ['ls', '-a'],
  'dir': ['ls'],
};

const _network = 'real network tools are not part of this simulation (planned for a future real-Linux lab).';
const _editor = 'text editors are not simulated. Read files with cat, head or tail; write with echo "text" > file.';
const _attacker =
    'not available in this simulation. You do not need it: the evidence of what the attacker did with it is already on disk.';

const Map<String, String> notSimulated = {
  'nano': _editor,
  'vim': _editor,
  'vi': _editor,
  'emacs': _editor,
  'less': 'not simulated. Use cat, or head / tail for long files (e.g. cat file | head -n 40).',
  'more': 'not simulated. Use cat, or head / tail for long files.',
  'su': 'interactive root shells are disabled here. Prefix a single command with sudo instead.',
  'ssh': _network,
  'scp': _network,
  'ping': _network,
  'nmap': _network,
  'netstat': _network,
  'ss': _network,
  'ip': _network,
  'ifconfig': _network,
  'wget': _network,
  'nc': _network,
  'curl': _attacker,
  'tar': _attacker,
  'gzip': _attacker,
  'chown': 'not simulated. Ownership is part of the evidence, so this case only needs chmod.',
  'apt': 'package management is not simulated.',
  'apt-get': 'package management is not simulated.',
  'python': 'programming languages are not part of this simulation.',
  'python3': 'programming languages are not part of this simulation.',
  'ps': 'process tools are not simulated. Evidence for this case is in files and logs.',
  'top': 'process tools are not simulated. Evidence for this case is in files and logs.',
  'kill': 'process tools are not simulated.',
  'tree': 'not simulated. Try: find . -type d  (lists every folder below this one).',
  'file': 'not simulated. Most evidence here is plain text; try cat or head.',
  'sha256sum': 'hashing is not simulated in version one.',
};
