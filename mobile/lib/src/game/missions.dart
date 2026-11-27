// The five connected missions. Their text comes from assets/data/missions.json
// (exported from the web game's src/game/missions.js); the answer checks are
// ported here, keyed by objective id. Mission 5 tasks check the live VFS.
import 'dart:convert';

import '../terminal/vfs.dart';

class CheckResult {
  const CheckResult.ok()
      : ok = true,
        msg = null;
  const CheckResult.no(this.msg) : ok = false;
  final bool ok;
  final String? msg;
}

const _ok = CheckResult.ok();
CheckResult _no(String msg) => CheckResult.no(msg);

String _strip(String? s) =>
    (s ?? '').trim().replaceAll(RegExp(r'''^['"`]+|['"`]+$'''), '').trim();
String _lower(String? s) => _strip(s).toLowerCase();

String normPath(String? s) {
  var p = _strip(s).replaceAll(RegExp(r'/{2,}'), '/');
  if (p.length > 1) p = p.replaceFirst(RegExp(r'/$'), '');
  return p;
}

String? normTime(String? s) {
  final m = RegExp(r'(\d{1,2})\s*[:.h]\s*(\d{2})').firstMatch(s ?? '');
  return m == null ? null : '${m.group(1)!.padLeft(2, '0')}:${m.group(2)}';
}

CheckResult Function(String?) _timeCheck(String expected, Map<String, String> near, {List<String> accept = const []}) {
  return (value) {
    final t = normTime(value);
    if (t == null) return _no('Give the time as HH:MM, e.g. 14:05.');
    if (t == expected || accept.contains(t)) return _ok;
    final n = near[t];
    if (n != null) return _no(n);
    return _no("$t doesn't match the evidence. Look again at the relevant log lines.");
  };
}

class Paths {
  static const home = '/home/investigator';
  static const briefing = '/cases/IR-0315/briefing.txt';
  static const authLog = '/var/log/auth.log';
  static const egressLog = '/var/log/egress.log';
  static const exposed = '/srv/research/lantern/orbit_solutions_v3.csv';
  static const staging = '/tmp/.cache';
  static const stagedCopy = '/tmp/.cache/orbit_solutions_v3.csv';
  static const shadow = '/etc/shadow';
}

int? fileMode(VFS vfs, String path) {
  final n = vfs.getNode(path);
  return n == null ? null : n.mode & 0x1FF;
}

bool isLocked(VFS vfs, String user) {
  for (final l in vfs.readSystemFile(Paths.shadow).split('\n')) {
    if (l.startsWith('$user:')) {
      final f = l.split(':');
      return f.length > 1 && f[1].startsWith('!');
    }
  }
  return false;
}

typedef Check = CheckResult Function(String? value, VFS vfs);

final Map<String, Check> _checks = {
  'm1-system': (v, _) {
    final a = _lower(v);
    if (a == 'archive01') return _ok;
    if (a.contains('halcyon') || a.contains('observatory')) {
      return _no('That is the organisation. Which server does the briefing name?');
    }
    if (a.contains('lantern')) return _no('LANTERN is the research project. Which computer was affected?');
    return _no('Not quite. The briefing lists the affected system near the top.');
  },
  'm1-reported': (v, _) => _timeCheck('08:12', {
        '07:40': '07:40 is when the partner observatory emailed Dr. Okafor. When did she report it?',
        '09:28': 'That is when you logged in. Look for the "Reported" line in the briefing.',
      })(v),
  'm1-evidence': (v, _) {
    final p = normPath(v);
    if (p == Paths.authLog) return _ok;
    if (p.endsWith('auth.log')) return _no('Right file. Now give its absolute path, starting with "/".');
    if (p.startsWith('/cases')) {
      return _no('That folder holds statements and snapshots. The briefing names a log as the FIRST evidence location.');
    }
    return _no('The briefing has a "FIRST EVIDENCE LOCATION" section.');
  },
  'm2-account': (v, _) {
    final a = _lower(v);
    if (a == 'tbrandt') return _ok;
    if (a == 'theo' || a == 'theo brandt') return _no('That is the person. What is the account (user) name in the log?');
    if (['admin', 'root', 'test', 'guest', 'ubuntu', 'observatory'].contains(a)) {
      return _no('Those guesses all failed, so nobody got in that way. Which account had failures followed by an "Accepted" line?');
    }
    if (a == 'lnakamura') {
      return _no('One failure from an internal 10.20 address and then a success a few seconds later: that is a typo, which is normal.');
    }
    return _no('Search for failures and successes. Which account appears in both, from the same outside address?');
  },
  'm2-ip': (v, _) {
    final a = _lower(v);
    if (a == '203.0.113.47') return _ok;
    if (a == '10.20.3.22') {
      return _no("10.20.3.22 is inside the observatory (10.20.x.x). Those are Theo's daytime logins from the control room.");
    }
    if (a == '192.0.2.88') return _no('That address failed twice at 04:12 and gave up. It never got in, so it is background noise.');
    if (a.startsWith('10.20.')) return _no('10.20.x.x addresses are inside the observatory. Look for the outside address.');
    return _no('Look at the "from" part of the failed and accepted lines.');
  },
  'm2-login': (v, _) => _timeCheck('02:14', {
        '09:15': '09:15 on 14 March is a normal login from the control room (10.20.3.22).',
        '16:58': '16:58 on 14 March is a normal login from the control room (10.20.3.22).',
        '02:09': '02:09 is when the password guessing against this account began. When was the success?',
        '01:58': '01:58 is when the address started guessing usernames. When did it get in?',
      })(v),
  'm2-logout': (v, _) => _timeCheck('02:41', {
        '12:30': '12:30 ends one of the daytime sessions from the control room.',
        '17:49': '17:49 ends one of the daytime sessions from the control room.',
      })(v),
  'm3-path': (v, _) {
    final p = normPath(v);
    if (p == Paths.exposed) return _ok;
    if (p == Paths.stagedCopy) {
      return _no('That is a copy somebody made (you will need it in Mission 4). Find the original under /srv.');
    }
    if (p.endsWith('orbit_solutions_v3.csv')) return _no('Right file. Give the absolute path from "/".');
    if (p.endsWith('orbit_solutions_v2.csv')) return _no('Check its permissions with ls -l. v2 is 640, so "other" gets nothing.');
    if (p.endsWith('discovery_draft.tex')) return _no("The draft is 640. Theo's account was refused when it tried to read it.");
    if (p.endsWith('observing_schedule.txt') || p.endsWith('star_party_2026.txt')) {
      return _no('That file is meant to be public (644 is fine for it). Look for sensitive data with too-open permissions.');
    }
    return _no('Search /srv/research for a sensitive file that everyone can read or write.');
  },
  'm3-mode': (v, _) {
    final a = _lower(v).replaceFirst(RegExp(r'^0(?=\d{3}$)'), '');
    if (a == '666' || a == 'rw-rw-rw-' || a == '-rw-rw-rw-') return _ok;
    if (a == '644' || a == '640') {
      return _no('That is a safer mode, but not the one this file had. Use stat or ls -l on it (or check the snapshot).');
    }
    return _no('stat shows it as "Access: (0NNN/...)". Each digit is read 4 + write 2 + execute 1.');
  },
  'm3-atime': (v, _) => _timeCheck('02:33', {
        '16:20': '16:20 on 12 March is Modify/Change: when the pipeline wrote the content. Access is when it was last read.',
        '09:15': '09:15 is when the snapshot was taken, not a timestamp on the file itself.',
      })(v),
  'm4-staging': (v, _) {
    final p = normPath(v);
    if (p == Paths.staging) return _ok;
    if (p == '.cache' || p == 'cache') return _no('Give the absolute path from "/".');
    if (p == Paths.stagedCopy) return _no('That is the file inside it. Which directory?');
    if (p == '/tmp') return _no('Close: the staging directory is inside /tmp, and its name is hidden. Try ls -a /tmp.');
    return _no('Read the bash history: where did the attacker mkdir and cp to?');
  },
  'm4-dest': (v, _) {
    final a = _lower(v)
        .replaceFirst(RegExp(r':443$'), '')
        .replaceFirst(RegExp(r'^https?://'), '')
        .replaceFirst(RegExp(r'/.*$'), '');
    if (a == '198.51.100.23') return _ok;
    if (a == '203.0.113.47') return _no('That is where the attacker logged in FROM. Where did the data go TO?');
    if (a == '10.20.0.12') {
      return _no('That is the nightly backup: large, but internal, scheduled at 01:00, run by the backup account. Expected traffic.');
    }
    if (a.startsWith('10.20.')) return _no('That is an internal observatory server. Look for an outside destination.');
    return _no('Check the curl line in the history, and confirm it in /var/log/egress.log.');
  },
  'm4-time': (v, _) => _timeCheck(
        '02:36',
        {
          '01:00': '01:00 is the nightly internal backup.',
          '02:14': '02:14 is the login. When did data leave?',
          '02:33': '02:33 is when the file was read and copied. When was it sent?',
        },
        accept: ['02:37'],
      )(v),
  'm5-chmod': (_, vfs) {
    final m = fileMode(vfs, Paths.exposed);
    if (m == null) return _no('The file is missing! Reset the case if you deleted it.');
    if (m == 0x1A0) return _ok; // 0o640
    final s = m.toRadixString(8).padLeft(3, '0');
    if (m & 7 == 0) return _no('Currently $s. "Other" is closed, good. Now match the policy exactly (group read-only).');
    return _no('Currently $s. Everyone can still ${m & 4 != 0 ? 'read' : 'access'} it.');
  },
  'm5-lock': (_, vfs) => isLocked(vfs, 'tbrandt') ? _ok : _no('tbrandt can still log in with a password.'),
};

class ChoiceOption {
  ChoiceOption(Map m)
      : id = m['id'] as String,
        label = m['label'] as String,
        feedback = m['feedback'] as String?;
  final String id;
  final String label;
  final String? feedback;
}

class Objective {
  Objective(Map m)
      : id = m['id'] as String,
        kind = m['kind'] as String,
        prompt = m['prompt'] as String,
        placeholder = m['placeholder'] as String?,
        why = (m['why'] as String?) ?? '',
        answer = m['answer'] as String?,
        options = [for (final o in (m['options'] as List?) ?? const []) ChoiceOption(o as Map)];
  final String id;

  /// 'text', 'choice' or 'task'.
  final String kind;
  final String prompt;
  final String? placeholder;
  final String why;
  final String? answer;
  final List<ChoiceOption> options;

  CheckResult check(String? value, VFS vfs) {
    if (kind == 'choice') {
      if (value == answer) return _ok;
      ChoiceOption? opt;
      for (final o in options) {
        if (o.id == value) opt = o;
      }
      return _no(opt?.feedback ?? 'Not quite. Think about what the evidence actually shows.');
    }
    final c = _checks[id];
    return c == null ? _no('Not quite.') : c(value, vfs);
  }
}

class Mission {
  Mission(Map m)
      : id = m['id'] as String,
        number = m['number'] as int,
        title = m['title'] as String,
        location = m['location'] as String,
        story = (m['story'] as List).cast<String>(),
        learn = (m['learn'] as List).cast<String>(),
        conceptTitle = (m['concept'] as Map?)?['title'] as String?,
        conceptBody = (m['concept'] as Map?)?['body'] as String?,
        conceptDiagram = (m['concept'] as Map?)?['diagram'] == true,
        objectives = [for (final o in m['objectives'] as List) Objective(o as Map)],
        hints = (m['hints'] as List).cast<String>(),
        debrief = (m['debrief'] as List).cast<String>();

  final String id;
  final int number;
  final String title;
  final String location;
  final List<String> story;
  final List<String> learn;
  final String? conceptTitle;
  final String? conceptBody;
  final bool conceptDiagram;
  final List<Objective> objectives;
  final List<String> hints;
  final List<String> debrief;

  /// Live warnings (only Mission 5 has any).
  List<String> warnings(VFS vfs) {
    if (id != 'm5') return const [];
    final w = <String>[];
    if (vfs.getNode(Paths.stagedCopy) == null) {
      w.add('The staged copy in /tmp/.cache is gone. In a real case, deleting evidence is a serious mistake. '
          'Use "Reset case" to restore it if you want to replay.');
    }
    final m = fileMode(vfs, Paths.exposed);
    if (m != null && m & 2 != 0 && m != 0x1B6) w.add('The orbit file is world-writable. That is worse than world-readable.');
    return w;
  }
}

class CaseData {
  CaseData(this.missions, this.timeline, this.clockStart);

  factory CaseData.fromJson(String text) {
    final j = jsonDecode(text) as Map<String, dynamic>;
    return CaseData(
      [for (final m in j['missions'] as List) Mission(m as Map)],
      [for (final t in j['timeline'] as List) ((t as List)[0] as String, t[1] as String)],
      j['clockStart'] as String,
    );
  }

  final List<Mission> missions;
  final List<(String, String)> timeline;
  final String clockStart;
}
