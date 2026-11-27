// Engine tests plus a full scripted walkthrough of case IR-0315, run through
// the real shell (the same idea as the web game's tests/engine.test.js).
import 'dart:convert';
import 'dart:io';

import 'package:cyber_detective/src/game/game.dart';
import 'package:cyber_detective/src/game/missions.dart';
import 'package:cyber_detective/src/terminal/docs.dart';
import 'package:cyber_detective/src/terminal/parser.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final data = CaseData.fromJson(File('assets/data/missions.json').readAsStringSync());
  final world = File('assets/data/world.json').readAsStringSync();
  loadDocs(File('assets/data/docs.json').readAsStringSync());

  Game newGame() => Game(data: data, worldJson: world)..boot(fresh: true);

  /// Runs a command and returns everything it printed.
  String run(Game g, String line) {
    final before = g.blocks.length;
    g.runLine(line);
    return g.blocks.skip(before + 1).where((b) => b.kind == 'out').expand((b) => b.spans).map((s) => s.$1).join();
  }

  test('parser: quotes, pipes, redirects and lists', () {
    final list = parse("grep 'Failed password' /var/log/auth.log | wc -l > n.txt && echo \"\$HOME\"", {'HOME': '/h'});
    expect(list, hasLength(2));
    expect(list[0].pipeline, hasLength(2));
    expect(list[0].pipeline[0].argv.map((w) => w.value), ['grep', 'Failed password', '/var/log/auth.log']);
    expect(list[0].pipeline[1].redirects.single.op, '>');
    expect(list[0].next, '&&');
    expect(list[1].pipeline[0].argv[1].value, '/h');
    expect(() => parse('ls |'), throwsA(isA<ParseError>()));
    expect(() => parse("echo 'oops"), throwsA(isA<ParseError>()));
  });

  test('basic navigation and files', () {
    final g = newGame();
    expect(run(g, 'pwd'), '/home/investigator\n');
    expect(run(g, 'ls'), contains('welcome.txt'));
    expect(run(g, 'cat welcome.txt'), contains('Welcome, investigator.'));
    expect(run(g, 'cd /nope'), contains('No such file or directory'));
    expect(run(g, 'echo hi > note.txt; cat note.txt'), 'hi\n');
    expect(run(g, 'cat /etc/shadow'), contains('Permission denied'));
    expect(run(g, 'sudo cat /etc/shadow'), contains('tbrandt:'));
    expect(run(g, 'nmap 10.0.0.1'), contains('not part of this simulation'));
    expect(run(g, 'ls /var/log | sort -r | head -n 1'), isNotEmpty);
    expect(run(g, 'help'), contains('SIMULATED'));
    expect(run(g, 'help grep'), contains('Usage:'));
  });

  test('tab completion', () {
    final g = newGame();
    expect(g.complete('ca', 2), ('cat ', 4));
    expect(g.complete('cat wel', 7), ('cat welcome.txt ', 16));
    expect(g.complete('cd /var/l', 9), ('cd /var/log/', 12));
  });

  test('the whole case can be solved through the terminal', () {
    final g = newGame();

    // Mission 1
    expect(run(g, 'cat /cases/IR-0315/briefing.txt'), contains('archive01'));
    expect(g.submit('m1-system', 'Halcyon'), isFalse);
    expect(g.feedback['m1-system'], contains('organisation'));
    expect(g.submit('m1-system', 'archive01'), isTrue);
    expect(g.submit('m1-reported', '8:12'), isTrue);
    expect(g.submit('m1-evidence', '/var/log/auth.log/'), isTrue);
    expect(g.missionComplete(), isTrue);
    g.advance();

    // Mission 2
    expect(run(g, 'grep "Failed password for tbrandt" /var/log/auth.log | wc -l').trim(), '12');
    expect(run(g, 'grep Accepted /var/log/auth.log | grep 203.0.113.47'), contains('02:14'));
    for (final (id, answer) in [
      ('m2-account', 'tbrandt'),
      ('m2-ip', '203.0.113.47'),
      ('m2-login', '02:14'),
      ('m2-logout', '02:41'),
    ]) {
      expect(g.submit(id, answer), isTrue, reason: '$id: ${g.feedback[id]}');
    }
    g.advance();

    // Mission 3
    expect(run(g, 'find /srv -perm 666 2>/dev/null'), contains(Paths.exposed));
    expect(run(g, 'stat ${Paths.exposed}'), contains('Access: 2026-03-15 02:33'));
    expect(run(g, 'id tbrandt'), isNot(contains('research')));
    for (final (id, answer) in [
      ('m3-path', Paths.exposed),
      ('m3-mode', '0666'),
      ('m3-class', 'other'),
      ('m3-atime', '02:33'),
    ]) {
      expect(g.submit(id, answer), isTrue, reason: '$id: ${g.feedback[id]}');
    }
    g.advance();

    // Mission 4
    expect(run(g, 'ls -a /tmp'), contains('.cache'));
    expect(run(g, 'cut -d" " -f4 /var/log/egress.log | sort | uniq -c'), contains('198.51.100.23'));
    expect(g.submit('m4-theo', 'theo'), isFalse);
    for (final (id, answer) in [
      ('m4-staging', '/tmp/.cache/'),
      ('m4-dest', 'https://198.51.100.23/upload'),
      ('m4-time', '02:36'),
      ('m4-theo', 'victim'),
    ]) {
      expect(g.submit(id, answer), isTrue, reason: '$id: ${g.feedback[id]}');
    }
    g.advance();

    // Mission 5: checked against the live filesystem
    expect(run(g, 'chmod 640 ${Paths.exposed}'), contains('Operation not permitted'));
    expect(g.isSolved('m5-chmod'), isFalse);
    run(g, 'sudo chmod 640 ${Paths.exposed}');
    expect(g.isSolved('m5-chmod'), isTrue);
    expect(run(g, 'ls -l /srv/research/lantern'), contains('-rw-r-----'));
    run(g, 'sudo passwd -l tbrandt');
    expect(g.isSolved('m5-lock'), isTrue);
    expect(run(g, 'sudo passwd -S tbrandt'), startsWith('tbrandt L'));
    expect(g.submit('m5-evidence', 'delete'), isFalse);
    expect(g.submit('m5-evidence', 'keep'), isTrue);
    expect(g.submit('m5-root', 'perm'), isTrue);
    expect(g.mission.warnings(g.vfs), isEmpty);
    expect(g.missionComplete(), isTrue);
    g.advance();
    expect(g.caseClosedPending, isTrue);
  });

  test('undoing a fix un-solves the live task', () {
    final g = newGame();
    g.state.mission = 4;
    run(g, 'sudo chmod 640 ${Paths.exposed}');
    expect(g.isSolved('m5-chmod'), isTrue);
    run(g, 'sudo chmod 666 ${Paths.exposed}');
    expect(g.isSolved('m5-chmod'), isFalse);
    run(g, 'rm /tmp/.cache/orbit_solutions_v3.csv');
    run(g, 'sudo rm /tmp/.cache/orbit_solutions_v3.csv');
    expect(g.mission.warnings(g.vfs).first, contains('staged copy'));
  });

  test('progress and filesystem changes survive a save and reload', () async {
    final dir = Directory.systemTemp.createTempSync('kali-');
    final file = File('${dir.path}/save.json');
    final g = Game(data: data, worldJson: world, saveFile: file)..boot(fresh: true);
    run(g, 'echo lead > ~/findings.txt');
    g.submit('m1-system', 'archive01');
    await g.saveNow();
    final again = Game(data: data, worldJson: world, saveFile: file)
      ..boot(saved: jsonDecode(file.readAsStringSync()) as Map<String, dynamic>);
    expect(again.isSolved('m1-system'), isTrue);
    expect(run(again, 'cat ~/findings.txt'), 'lead\n');
    expect(again.state.shell.history, contains('echo lead > ~/findings.txt'));
    dir.deleteSync(recursive: true);
  });
}
