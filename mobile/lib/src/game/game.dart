// The game controller: saved state, the shell, missions and live checks.
// Ported from the web game's src/main.js and src/game/state.js.
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';

import '../terminal/shell.dart';
import '../terminal/vfs.dart';
import 'missions.dart';

/// Bump when the world data changes shape, so stale saved filesystems are not reused.
const saveVersion = 1;
const _maxVirtualSeconds = 6 * 3600;

String addSeconds(String ts, int s) {
  final t = DateTime.parse('${ts.replaceFirst(' ', 'T')}Z').add(Duration(seconds: s));
  return t.toIso8601String().substring(0, 19).replaceFirst('T', ' ');
}

class SavedState {
  bool onboarded = false;
  int mission = 0;
  Map<String, bool> solved = {};
  Map<String, String> answers = {};
  Map<String, int> attempts = {};
  Map<String, int> hints = {};
  Map<String, bool> debriefed = {};
  String notes = '';
  ShellState shell = ShellState(cwd: Paths.home);
  Map<String, dynamic>? fs;
  int startedAt = DateTime.now().millisecondsSinceEpoch;
  int? completedAt;

  Map<String, Object?> toJson(VFS vfs) => {
        'version': saveVersion,
        'onboarded': onboarded,
        'mission': mission,
        'solved': solved,
        'answers': answers,
        'attempts': attempts,
        'hints': hints,
        'debriefed': debriefed,
        'notes': notes,
        'shell': {'cwd': shell.cwd, 'oldpwd': shell.oldpwd, 'history': shell.history},
        'fs': vfs.dirty ? vfs.root.toJson() : fs,
        'startedAt': startedAt,
        'completedAt': completedAt,
      };

  static SavedState fromJson(Map<String, dynamic> j) {
    final s = SavedState();
    if (j['version'] != saveVersion) return s;
    Map<String, T> map<T>(Object? v) =>
        v is Map ? {for (final e in v.entries) if (e.value is T) e.key as String: e.value as T} : <String, T>{};
    s.onboarded = j['onboarded'] == true;
    s.mission = j['mission'] is int ? j['mission'] as int : 0;
    s.solved = map<bool>(j['solved']);
    s.answers = map<String>(j['answers']);
    s.attempts = map<int>(j['attempts']);
    s.hints = map<int>(j['hints']);
    s.debriefed = map<bool>(j['debriefed']);
    s.notes = j['notes'] is String ? j['notes'] as String : '';
    final sh = j['shell'];
    if (sh is Map) {
      s.shell = ShellState(
        cwd: sh['cwd'] is String ? sh['cwd'] as String : Paths.home,
        oldpwd: sh['oldpwd'] as String?,
        history: [for (final h in (sh['history'] as List?) ?? const []) if (h is String) h],
      );
    }
    s.fs = j['fs'] is Map ? Map<String, dynamic>.from(j['fs'] as Map) : null;
    if (j['startedAt'] is int) s.startedAt = j['startedAt'] as int;
    s.completedAt = j['completedAt'] as int?;
    return s;
  }
}

/// One block of terminal output.
class TermBlock {
  TermBlock(this.kind, this.spans, {this.prompt});

  /// 'echo' (a typed command), 'out' (command output) or 'note' (game message).
  final String kind;
  final List<(String text, String? cls)> spans;
  final String? prompt;
}

class Game extends ChangeNotifier {
  Game({required this.data, required this.worldJson, this.saveFile});

  final CaseData data;
  final String worldJson;

  /// Where progress is saved; null keeps everything in memory (tests).
  final File? saveFile;

  late SavedState state;
  late VFS vfs;
  late Shell shell;
  final List<TermBlock> blocks = [];
  final Map<String, String> feedback = {};
  final Map<String, String> drafts = {};
  bool storageFailed = false;
  bool caseClosedPending = false;
  Timer? _saveTimer;
  String _lastWarnings = '';

  static const maxBlocks = 400;

  List<Mission> get missions => data.missions;
  Mission get mission => missions[state.mission.clamp(0, missions.length - 1)];

  /// Loads saved progress (or starts fresh) and prints the welcome.
  void boot({bool fresh = false, Map<String, dynamic>? saved}) {
    state = (!fresh && saved != null) ? SavedState.fromJson(saved) : SavedState();
    if (fresh) state.onboarded = true;
    final root = Node.fromJson(state.fs ?? jsonDecode(worldJson) as Map<String, dynamic>);
    vfs = VFS(root, clock: _clock);
    shell = Shell(vfs: vfs, state: state.shell, hooks: Hooks()..hint = revealHint);
    feedback.clear();
    drafts.clear();
    blocks.clear();

    // the saved directory might not exist any more (e.g. the player deleted it)
    try {
      final r = vfs.resolve(state.shell.cwd, '/', shell.player);
      if (!r.node!.isDir) throw StateError('not a dir');
    } catch (_) {
      state.shell.cwd = shell.player.home;
    }

    final restored = !fresh && (state.shell.history.isNotEmpty || state.solved.isNotEmpty);
    system('ArchiveOS 12 (simulated) · archive01 · Halcyon Ridge Observatory', 'hl');
    system(
      'This is a training simulation running on your phone. It is not Kali Linux or a real shell.\n'
      "Type 'help' for the supported commands. New here? Start with:  ls   then   cat welcome.txt",
      'sys',
    );
    if (restored) system('Session restored: your files, history, notes and progress were saved on this device.', 'muted');
    _announceMission();
    _lastWarnings = _warningsKey();
    notifyListeners();
  }

  String _clock() {
    final elapsed = ((DateTime.now().millisecondsSinceEpoch - state.startedAt) / 1000).floor();
    return addSeconds(data.clockStart, elapsed.clamp(0, _maxVirtualSeconds));
  }

  // ---------------------------------------------------------------- terminal

  void _push(TermBlock b) {
    blocks.add(b);
    if (blocks.length > maxBlocks) blocks.removeRange(0, blocks.length - maxBlocks);
  }

  /// A game message (not command output).
  void system(String text, [String cls = 'sys']) => _push(TermBlock('note', [(text, cls)]));

  String get prompt => '$playerName@$hostName:${shell.promptCwd()}\$ ';

  /// Runs a line typed by the player.
  void runLine(String line) {
    _push(TermBlock('echo', [(line, null)], prompt: prompt));
    if (line.trim().isEmpty) {
      notifyListeners();
      return;
    }
    final result = shell.run(line);
    if (result.clear) {
      blocks.clear();
    } else if (result.events.isNotEmpty) {
      _push(TermBlock('out', [for (final e in result.events) (e.text, e.stream == 'err' ? 'err' : e.cls)]));
    }
    final changed = _evaluateTasks();
    final w = _warningsKey();
    if (changed || w != _lastWarnings) _lastWarnings = w;
    persist();
    notifyListeners();
  }

  void echoCancelled(String line) {
    _push(TermBlock('echo', [('$line^C', null)], prompt: prompt));
    notifyListeners();
  }

  void clearScreen() {
    blocks.clear();
    notifyListeners();
  }

  /// Tab completion. Returns the new line and caret, or null to leave it.
  (String, int)? complete(String value, int caret) {
    final before = value.substring(0, caret);
    final after = value.substring(caret);
    final c = shell.complete(before);
    if (c.options.isEmpty) return null;
    String insert;
    if (c.options.length == 1) {
      final o = c.options.first;
      insert = o.$1 + (o.$2 ? '/' : ' ');
    } else {
      var common = c.options.first.$1;
      for (final o in c.options) {
        while (!o.$1.startsWith(common)) {
          common = common.substring(0, common.length - 1);
        }
      }
      if (common.length > c.token.length) {
        insert = common;
      } else {
        _push(TermBlock('echo', [(value, null)], prompt: prompt));
        final names = c.options.map((o) {
          final name = o.$1.contains('/') ? o.$1.substring(o.$1.lastIndexOf('/') + 1) : o.$1;
          return name + (o.$2 ? '/' : '');
        });
        _push(TermBlock('out', [('${names.join('  ')}\n', 'muted')]));
        notifyListeners();
        return null;
      }
    }
    final text = before.substring(0, c.start) + insert + after;
    return (text, c.start + insert.length);
  }

  // ---------------------------------------------------------------- missions

  bool isSolved(String id) => state.solved[id] == true;

  bool missionComplete([Mission? m]) => (m ?? mission).objectives.every((o) => isSolved(o.id));

  CheckResult taskStatus(Objective o) {
    if (isSolved(o.id) && missionComplete()) return const CheckResult.ok();
    return o.check(null, vfs);
  }

  void setFeedback(String id, String msg) {
    feedback[id] = msg;
    notifyListeners();
  }

  /// Checks an answer. Returns true when it was right.
  bool submit(String id, String? raw) {
    Objective? obj;
    for (final o in mission.objectives) {
      if (o.id == id) obj = o;
    }
    if (obj == null) return false;
    final value = (raw ?? '').trim();
    if (value.isEmpty) {
      setFeedback(id, obj.kind == 'choice' ? 'Pick one option first.' : 'Type an answer first.');
      return false;
    }
    final result = obj.check(value, vfs);
    if (result.ok) {
      state.solved[id] = true;
      state.answers[id] = value;
      feedback.remove(id);
      _afterProgress();
    } else {
      state.attempts[id] = (state.attempts[id] ?? 0) + 1;
      feedback[id] = result.msg ?? '';
    }
    persist();
    notifyListeners();
    return result.ok;
  }

  int hintsUsed(Mission m) => state.hints[m.id] ?? 0;

  /// Reveals the next hint. Returns plain text for the terminal `hint` command.
  String revealHint() {
    final m = mission;
    if (missionComplete(m)) return 'This mission is complete. Read the debrief in the Case tab.';
    final used = hintsUsed(m);
    if (used >= m.hints.length) return '${stripTags(m.hints.last)}  (that was the last hint)';
    state.hints[m.id] = used + 1;
    persist();
    notifyListeners();
    return stripTags(m.hints[used]);
  }

  bool get isLastMission => state.mission == missions.length - 1;

  void advance() {
    if (isLastMission) {
      state.completedAt ??= DateTime.now().millisecondsSinceEpoch;
      caseClosedPending = true;
      persist();
      notifyListeners();
      return;
    }
    state.debriefed[mission.id] = true;
    state.mission++;
    persist();
    _announceMission();
    notifyListeners();
  }

  void finishOnboarding() {
    state.onboarded = true;
    persist();
    notifyListeners();
  }

  void setNotes(String text) {
    state.notes = text;
    persist();
  }

  void _afterProgress() {
    final m = mission;
    if (missionComplete(m)) {
      system('\n★ Mission ${m.number} complete: ${m.title}. Read the debrief in the Case tab.\n', 'ok');
    }
  }

  /// Re-checks objectives that depend on the live filesystem (Mission 5 tasks).
  bool _evaluateTasks() {
    final m = mission;
    if (missionComplete(m)) return false;
    var changed = false;
    for (final o in m.objectives) {
      if (o.kind != 'task') continue;
      final ok = o.check(null, vfs).ok;
      if (ok != isSolved(o.id)) {
        changed = true;
        if (ok) {
          state.solved[o.id] = true;
          state.answers[o.id] = 'done';
          system('✓ Objective complete: ${o.prompt}', 'ok');
          _afterProgress();
        } else {
          state.solved.remove(o.id);
          system('✗ Objective no longer met: ${o.prompt}', 'err');
        }
      }
    }
    return changed;
  }

  String _warningsKey() => jsonEncode(mission.warnings(vfs));

  void _announceMission() {
    final m = mission;
    system('\n── Mission ${m.number} of ${missions.length}: ${m.title} ──  (objectives are in the Case tab)\n', 'hl');
  }

  ({int minutes, int hints, int wrong}) stats() {
    final ms = (state.completedAt ?? DateTime.now().millisecondsSinceEpoch) - state.startedAt;
    return (
      minutes: (ms / 60000).round().clamp(1, 1 << 30),
      hints: state.hints.values.fold(0, (a, b) => a + b),
      wrong: state.attempts.values.fold(0, (a, b) => a + b),
    );
  }

  // ---------------------------------------------------------------- saving

  void persist() {
    _saveTimer?.cancel();
    _saveTimer = Timer(const Duration(milliseconds: 250), saveNow);
  }

  Future<void> saveNow() async {
    _saveTimer?.cancel();
    final file = saveFile;
    if (file == null) return;
    try {
      final json = state.toJson(vfs);
      if (vfs.dirty) state.fs = json['fs'] as Map<String, dynamic>?;
      final tmp = File('${file.path}.tmp');
      await tmp.writeAsString(jsonEncode(json), flush: true);
      await tmp.rename(file.path);
    } catch (_) {
      if (!storageFailed) {
        storageFailed = true;
        notifyListeners();
      }
    }
  }

  Future<void> reset() async {
    _saveTimer?.cancel();
    try {
      if (saveFile != null && saveFile!.existsSync()) saveFile!.deleteSync();
    } catch (_) {}
    caseClosedPending = false;
    boot(fresh: true);
    await saveNow();
  }

  @override
  void dispose() {
    _saveTimer?.cancel();
    super.dispose();
  }
}

/// Drops the light HTML used in mission text.
String stripTags(String html) => html
    .replaceAll(RegExp(r'<br\s*/?>'), '\n')
    .replaceAll(RegExp(r'<[^>]+>'), '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');

/// Parses a save file; null if it is damaged (the game then starts fresh).
Map<String, dynamic>? decodeSave(String text) {
  try {
    return jsonDecode(text) as Map<String, dynamic>;
  } catch (_) {
    return null;
  }
}
