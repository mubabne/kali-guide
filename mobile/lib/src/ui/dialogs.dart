import 'package:flutter/material.dart';

import '../game/game.dart';
import '../terminal/commands.dart' show commands;
import 'html_text.dart';
import 'theme.dart';

const _t = TextStyle(color: K.text, height: 1.5, fontSize: 14.5);

Future<void> showOnboarding(BuildContext context) => showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (c) => AlertDialog(
        title: const Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('CASE IR-0315 · HALCYON RIDGE OBSERVATORY',
              style: TextStyle(color: K.accent, fontSize: 11, letterSpacing: 1.2, fontWeight: FontWeight.w700)),
          SizedBox(height: 6),
          Text('Cyber Detective: The Missing Files'),
        ]),
        content: const SingleChildScrollView(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            Text(
              "Unreleased research data has leaked from an observatory's archive server. You are the investigator. "
              'Use Linux commands to find out how it happened, where the data went, and how to close the hole.',
              style: _t,
            ),
            SizedBox(height: 10),
            HtmlText('• <b>Terminal tab:</b> type commands and press Enter. Start with <code>ls</code> and <code>cat welcome.txt</code>.', style: _t),
            SizedBox(height: 4),
            HtmlText('• <b>Case tab:</b> five missions, each with questions to answer from the evidence. Hints are there when you need them.', style: _t),
            SizedBox(height: 4),
            HtmlText('• <b>No experience needed.</b> The Guide explains every command with examples you can tap.', style: _t),
            SizedBox(height: 10),
            HtmlText(
              '<b>This is a simulation.</b> The terminal runs entirely on your phone on a fictional, built-in filesystem with a '
              'documented subset of Linux commands. It is not Kali Linux, not a real shell, and it never touches your device '
              'or any network. All people, data and addresses are made up.',
              style: TextStyle(color: K.text2, height: 1.5, fontSize: 13.5),
            ),
            SizedBox(height: 8),
            Text('Progress, notes and history are saved on this device only. About 20 to 30 minutes.',
                style: TextStyle(color: K.muted, fontSize: 12.5)),
          ]),
        ),
        actions: [FilledButton(onPressed: () => Navigator.pop(c), child: const Text('Start investigating'))],
      ),
    );

Future<void> showHelp(BuildContext context) => showDialog<void>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Help'),
        content: SingleChildScrollView(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            const HtmlText(
              '<b>Simulated terminal.</b> This game runs a terminal simulation with a virtual filesystem. It does not run '
              'Kali Linux or a real operating-system shell. Commands work on fictional data and support a documented subset '
              'of real options. Network tools, package managers, editors and real exploitation are not included.',
              style: _t,
            ),
            const SizedBox(height: 12),
            const Text('How to play', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
            const SizedBox(height: 4),
            for (final s in const [
              'Read the mission in the Case tab.',
              'Explore the evidence with terminal commands.',
              'Type answers into the objectives and press Check. Wrong answers give feedback and cost nothing.',
              'Mission 5 objectives check the real state of the virtual system, so make the change and verify it.',
            ])
              Text('• $s', style: _t),
            const SizedBox(height: 12),
            const Text('Supported commands', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
            const SizedBox(height: 4),
            Text(([...commands.keys.where((n) => n != 'logout' && n != 'exit'), 'sudo']..sort()).join('  '),
                style: const TextStyle(fontFamily: mono, color: K.cyan, fontSize: 13, height: 1.6)),
            const SizedBox(height: 6),
            const Text(
              'Plus pipes |, redirects > >> 2> < 2>&1, command lists ; && ||, quotes, * ? globs, ~, \$HOME, \$USER. '
              'Type help <command> in the terminal for details.',
              style: TextStyle(color: K.muted, fontSize: 13, height: 1.4),
            ),
            const SizedBox(height: 12),
            const Text('Keys', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
            const SizedBox(height: 4),
            const Text(
              'The bar under the terminal has Tab (complete a command or path), ↑ ↓ (previous / next command), '
              '^C (cancel the line), and symbols that are hard to reach on a phone keyboard.',
              style: _t,
            ),
            const SizedBox(height: 12),
            const Text('Saving', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
            const SizedBox(height: 4),
            const Text(
              'Progress, notes, command history, your current directory and changes to the virtual files are saved on this '
              'device. Nothing is sent anywhere. Use "Reset case" in the menu to start over.',
              style: _t,
            ),
          ]),
        ),
        actions: [FilledButton(onPressed: () => Navigator.pop(c), child: const Text('Close'))],
      ),
    );

Future<bool> confirmReset(BuildContext context) async {
  final ok = await showDialog<bool>(
    context: context,
    builder: (c) => AlertDialog(
      title: const Text('Reset the case?'),
      content: const Text(
        'This erases your progress, answers, notes, command history and every change you made to the virtual files, '
        'then starts the case from the beginning.',
        style: _t,
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
        FilledButton(
          style: FilledButton.styleFrom(backgroundColor: K.red),
          onPressed: () => Navigator.pop(c, true),
          child: const Text('Reset case'),
        ),
      ],
    ),
  );
  return ok == true;
}

/// Shown after the last mission.
class CaseClosedScreen extends StatelessWidget {
  const CaseClosedScreen({super.key, required this.game, required this.onReplay});
  final Game game;
  final VoidCallback onReplay;

  @override
  Widget build(BuildContext context) {
    final s = game.stats();
    Widget stat(String label, String value) => Expanded(
          child: Container(
            padding: const EdgeInsets.symmetric(vertical: 10),
            margin: const EdgeInsets.symmetric(horizontal: 3),
            decoration: BoxDecoration(color: K.panel2, borderRadius: BorderRadius.circular(8)),
            child: Column(children: [
              Text(value, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: K.accent)),
              Text(label, textAlign: TextAlign.center, style: const TextStyle(color: K.muted, fontSize: 11.5)),
            ]),
          ),
        );
    return Scaffold(
      appBar: AppBar(title: const Text('Case closed')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 20, 16, 32),
        children: [
          Center(
            child: Transform.rotate(
              angle: -0.05,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                decoration: BoxDecoration(border: Border.all(color: K.accent, width: 2.5), borderRadius: BorderRadius.circular(6)),
                child: const Text('CASE CLOSED',
                    style: TextStyle(color: K.accent, fontWeight: FontWeight.w900, letterSpacing: 3, fontSize: 18)),
              ),
            ),
          ),
          const SizedBox(height: 16),
          const Text('IR-0315 is solved', textAlign: TextAlign.center, style: TextStyle(fontSize: 24, fontWeight: FontWeight.w700)),
          const SizedBox(height: 10),
          const Text(
            'A reused password let an outsider log in as Theo Brandt. A research file left at mode 666 let that login read '
            'embargoed data, and 46 MB went to 198.51.100.23. You found it, fixed it, and kept the evidence intact.',
            style: _t,
          ),
          const SizedBox(height: 16),
          for (final (time, event) in game.data.timeline)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                SizedBox(
                  width: 118,
                  child: Text(time, style: const TextStyle(fontFamily: mono, color: K.cyan, fontSize: 12.5)),
                ),
                Expanded(child: Text(event, style: const TextStyle(height: 1.4, fontSize: 14))),
              ]),
            ),
          const SizedBox(height: 12),
          Row(children: [
            stat('Missions', '${game.missions.length}/${game.missions.length}'),
            stat('Hints used', '${s.hints}'),
            stat('Wrong guesses', '${s.wrong}'),
            stat('Time', '${s.minutes} min'),
          ]),
          const SizedBox(height: 18),
          const Text('What you practised', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
          const SizedBox(height: 6),
          const Text(
            'pwd  ls  cd  cat  grep  head  tail  |  wc  find  ls -l  stat  id  ls -a  cut  sort  uniq -c  chmod  sudo  passwd -l',
            style: TextStyle(fontFamily: mono, color: K.cyan, height: 1.6, fontSize: 13),
          ),
          const SizedBox(height: 16),
          const Text('Keep going', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
          const SizedBox(height: 6),
          const Text(
            'Ready for a real shell? Wargames like OverTheWire Bandit (overthewire.org) and picoCTF (picoctf.org) use the same '
            'skills on real Linux systems. Learn what Kali is for at kali.org. (This game is not affiliated with any of them.)',
            style: _t,
          ),
          const SizedBox(height: 20),
          FilledButton(onPressed: () => Navigator.pop(context), child: const Text('Keep exploring')),
          const SizedBox(height: 8),
          OutlinedButton(
            onPressed: () {
              Navigator.pop(context);
              onReplay();
            },
            child: const Text('Play again from the start'),
          ),
        ],
      ),
    );
  }
}
