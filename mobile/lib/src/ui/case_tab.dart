import 'package:flutter/material.dart';

import '../game/game.dart';
import '../game/missions.dart';
import 'html_text.dart';
import 'theme.dart';

/// The active mission: story, concept, objectives, hints or debrief, and
/// the case file of finished missions.
class CaseTab extends StatelessWidget {
  const CaseTab({super.key, required this.game, required this.onPaste, required this.onGuide});
  final Game game;
  final void Function(String) onPaste;
  final void Function(String) onGuide;

  @override
  Widget build(BuildContext context) {
    final m = game.mission;
    final done = game.missionComplete(m);
    final warnings = m.warnings(game.vfs);
    const body = TextStyle(color: K.text, fontSize: 15, height: 1.5);
    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 14, 14, 28),
      children: [
        Text('MISSION ${m.number} OF ${game.missions.length}',
            style: const TextStyle(color: K.accent, fontSize: 12, letterSpacing: 1.3, fontWeight: FontWeight.w700)),
        const SizedBox(height: 4),
        Text(m.title, style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
        Text(m.location, style: const TextStyle(fontFamily: mono, color: K.muted, fontSize: 12.5)),
        const SizedBox(height: 12),
        for (final p in m.story) ...[
          HtmlText(p, style: body, onPaste: onPaste),
          const SizedBox(height: 10),
        ],
        if (m.conceptTitle != null) ...[
          _Concept(mission: m, onPaste: onPaste),
          const SizedBox(height: 12),
        ],
        Wrap(
          spacing: 6,
          runSpacing: 6,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            const Text('Commands:', style: TextStyle(color: K.text2, fontSize: 13)),
            for (final c in m.learn)
              ActionChip(
                label: Text(c, style: const TextStyle(fontFamily: mono, color: K.cyan, fontSize: 12.5)),
                backgroundColor: K.panel2,
                side: const BorderSide(color: K.line2),
                visualDensity: VisualDensity.compact,
                onPressed: () => onGuide(c),
              ),
          ],
        ),
        const SizedBox(height: 18),
        const Text('Objectives', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        for (final (i, o) in m.objectives.indexed) ...[
          _ObjectiveCard(key: ValueKey(o.id), game: game, objective: o, index: i, onPaste: onPaste),
          const SizedBox(height: 10),
        ],
        if (warnings.isNotEmpty)
          Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: K.redBg,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: K.red.withValues(alpha: 0.6)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [for (final w in warnings) Text('⚠ $w', style: const TextStyle(color: K.red, height: 1.4))],
            ),
          ),
        if (done) _Debrief(game: game, onPaste: onPaste) else _Hints(game: game, onPaste: onPaste),
        if (game.state.mission > 0) ...[
          const SizedBox(height: 18),
          const Text('Case file', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          for (final fm in game.missions.take(game.state.mission)) _CaseFileItem(game: game, mission: fm, onPaste: onPaste),
        ],
      ],
    );
  }
}

class _Concept extends StatelessWidget {
  const _Concept({required this.mission, required this.onPaste});
  final Mission mission;
  final void Function(String) onPaste;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: K.panel,
        borderRadius: BorderRadius.circular(10),
        border: const Border(left: BorderSide(color: K.cyan, width: 3)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(mission.conceptTitle!, style: const TextStyle(color: K.cyan, fontWeight: FontWeight.w700, fontSize: 15)),
          const SizedBox(height: 8),
          if (mission.conceptDiagram)
            const PermissionDiagram()
          else
            HtmlText(mission.conceptBody ?? '', style: const TextStyle(color: K.text2, height: 1.5, fontSize: 14), onPaste: onPaste),
        ],
      ),
    );
  }
}

/// The web game's permission diagram: -rw-r----- in four parts.
class PermissionDiagram extends StatelessWidget {
  const PermissionDiagram({super.key});

  @override
  Widget build(BuildContext context) {
    Widget seg(String chars, Color color, String who, String detail) => Expanded(
          flex: chars.length + 1,
          child: Container(
            padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 4),
            margin: const EdgeInsets.symmetric(horizontal: 2),
            decoration: BoxDecoration(
              color: color.withValues(alpha: 0.12),
              border: Border.all(color: color.withValues(alpha: 0.6)),
              borderRadius: BorderRadius.circular(6),
            ),
            child: Column(children: [
              Text(chars, style: TextStyle(fontFamily: mono, color: color, fontSize: 16, fontWeight: FontWeight.w700)),
              const SizedBox(height: 2),
              Text(who, style: const TextStyle(color: K.text, fontSize: 12, fontWeight: FontWeight.w600)),
              Text(detail, textAlign: TextAlign.center, style: const TextStyle(color: K.muted, fontSize: 10.5)),
            ]),
          ),
        );
    const t = TextStyle(color: K.text2, height: 1.5, fontSize: 14);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const HtmlText('In <code>ls -l</code> output, the first column is a permission string. Read it in four parts:', style: t),
        const SizedBox(height: 10),
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          seg('-', K.muted, 'type', '- file, d dir'),
          seg('rw-', K.accent, 'owner', "the file's user"),
          seg('r--', K.cyan, 'group', 'members of its group'),
          seg('---', K.violet, 'other', 'everyone else'),
        ]),
        const SizedBox(height: 10),
        const HtmlText(
          'r = 4, w = 2, x = 1. Add them per part: <code>rw- r-- ---</code> = 6 4 0 = <b>640</b>. '
          'Linux checks in order: owner? then group? otherwise <b>other</b>.',
          style: t,
        ),
      ],
    );
  }
}

class _ObjectiveCard extends StatefulWidget {
  const _ObjectiveCard({super.key, required this.game, required this.objective, required this.index, required this.onPaste});
  final Game game;
  final Objective objective;
  final int index;
  final void Function(String) onPaste;

  @override
  State<_ObjectiveCard> createState() => _ObjectiveCardState();
}

class _ObjectiveCardState extends State<_ObjectiveCard> {
  late final TextEditingController _text =
      TextEditingController(text: widget.game.drafts[widget.objective.id] ?? '');

  Game get game => widget.game;
  Objective get o => widget.objective;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  void _check(String? value) {
    FocusScope.of(context).unfocus();
    final ok = game.submit(o.id, value);
    if (ok && mounted) {
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(const SnackBar(content: Text('Correct. See "Why it matters".'), duration: Duration(seconds: 2)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final solved = game.isSolved(o.id);
    final fb = game.feedback[o.id];
    final children = <Widget>[
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        CircleAvatar(
          radius: 12,
          backgroundColor: solved ? K.okBg : K.panel2,
          child: solved
              ? const Icon(Icons.check, size: 15, color: K.accent)
              : Text('${widget.index + 1}', style: const TextStyle(fontSize: 12, color: K.text2)),
        ),
        const SizedBox(width: 10),
        Expanded(child: Text(o.prompt, style: const TextStyle(fontWeight: FontWeight.w600, height: 1.35))),
      ]),
      const SizedBox(height: 10),
    ];

    if (o.kind == 'task') {
      final status = game.taskStatus(o);
      children.add(Row(children: [
        Icon(Icons.circle, size: 10, color: status.ok ? K.accent : K.amber),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            status.ok ? 'Done. Verified against the live system.' : (status.msg ?? 'Not done yet.'),
            style: TextStyle(color: status.ok ? K.accent : K.amber, height: 1.35),
          ),
        ),
      ]));
    } else if (solved) {
      final ans = game.state.answers[o.id];
      final shown = o.kind == 'choice' ? o.options.where((x) => x.id == ans).map((x) => x.label).firstOrNull : ans;
      children.add(Text.rich(TextSpan(children: [
        const TextSpan(text: 'Your answer: ', style: TextStyle(color: K.muted)),
        TextSpan(text: shown ?? ''),
      ])));
    } else if (o.kind == 'text') {
      children.add(Row(children: [
        Expanded(
          child: TextField(
            controller: _text,
            autocorrect: false,
            enableSuggestions: false,
            textCapitalization: TextCapitalization.none,
            style: const TextStyle(fontFamily: mono, fontSize: 14),
            decoration: InputDecoration(hintText: o.placeholder),
            onChanged: (v) => game.drafts[o.id] = v,
            onSubmitted: _check,
          ),
        ),
        const SizedBox(width: 8),
        FilledButton(onPressed: () => _check(_text.text), child: const Text('Check')),
      ]));
    } else if (o.kind == 'choice') {
      final picked = game.drafts[o.id];
      children.add(RadioGroup<String>(
        groupValue: picked,
        onChanged: (v) => setState(() => game.drafts[o.id] = v ?? ''),
        child: Column(children: [
          for (final opt in o.options)
            RadioListTile<String>(
              value: opt.id,
              dense: true,
              contentPadding: EdgeInsets.zero,
              title: Text(opt.label, style: const TextStyle(height: 1.35, fontSize: 14)),
            ),
        ]),
      ));
      children.add(Align(
        alignment: Alignment.centerRight,
        child: FilledButton(onPressed: () => _check(game.drafts[o.id]), child: const Text('Check')),
      ));
    }

    if (!solved && fb != null) {
      children.add(Container(
        margin: const EdgeInsets.only(top: 10),
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(color: K.redBg, borderRadius: BorderRadius.circular(8)),
        child: Text(fb, style: const TextStyle(color: K.red, height: 1.4)),
      ));
    }
    if (solved) {
      children.add(Container(
        margin: const EdgeInsets.only(top: 10),
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(color: K.okBg, borderRadius: BorderRadius.circular(8)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('WHY IT MATTERS', style: TextStyle(color: K.accent, fontSize: 11, letterSpacing: 1.2, fontWeight: FontWeight.w700)),
          const SizedBox(height: 4),
          HtmlText(o.why, style: const TextStyle(color: K.text, height: 1.45, fontSize: 14), onPaste: widget.onPaste),
        ]),
      ));
    }

    return Card(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(10),
        side: BorderSide(color: solved ? K.accent.withValues(alpha: 0.5) : K.line),
      ),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children),
      ),
    );
  }
}

class _Hints extends StatelessWidget {
  const _Hints({required this.game, required this.onPaste});
  final Game game;
  final void Function(String) onPaste;

  @override
  Widget build(BuildContext context) {
    final m = game.mission;
    final used = game.hintsUsed(m);
    final remaining = m.hints.length - used;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(children: [
              const Expanded(child: Text('Stuck?', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700))),
              if (remaining > 0)
                OutlinedButton(
                  onPressed: game.revealHint,
                  child: Text(used > 0 ? 'Next hint (${used + 1} of ${m.hints.length})' : 'Show a hint (1 of ${m.hints.length})'),
                )
              else
                const Text('All hints shown', style: TextStyle(color: K.muted)),
            ]),
            const SizedBox(height: 8),
            if (used == 0)
              const Text('Hints get more specific each time. Try exploring first: wrong answers cost nothing.',
                  style: TextStyle(color: K.muted, fontSize: 13))
            else
              for (final (i, h) in m.hints.take(used).indexed)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${i + 1}. ', style: const TextStyle(color: K.amber, fontWeight: FontWeight.w700)),
                    Expanded(child: HtmlText(h, style: const TextStyle(color: K.text, height: 1.45, fontSize: 14), onPaste: onPaste)),
                  ]),
                ),
          ],
        ),
      ),
    );
  }
}

class _Debrief extends StatelessWidget {
  const _Debrief({required this.game, required this.onPaste});
  final Game game;
  final void Function(String) onPaste;

  @override
  Widget build(BuildContext context) {
    final m = game.mission;
    final next = game.isLastMission ? null : game.missions[game.state.mission + 1];
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: K.okBg,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: K.accent.withValues(alpha: 0.6)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text('MISSION COMPLETE', style: TextStyle(color: K.accent, fontSize: 12, letterSpacing: 1.3, fontWeight: FontWeight.w700)),
          const SizedBox(height: 6),
          const Text('Debrief', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          for (final p in m.debrief) ...[
            HtmlText(p, style: const TextStyle(color: K.text, height: 1.5, fontSize: 14.5), onPaste: onPaste),
            const SizedBox(height: 8),
          ],
          const SizedBox(height: 4),
          FilledButton(
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(46)),
            onPressed: game.advance,
            child: Text(next == null ? 'Close the case →' : 'Start Mission ${m.number + 1}: ${next.title} →'),
          ),
        ],
      ),
    );
  }
}

class _CaseFileItem extends StatelessWidget {
  const _CaseFileItem({required this.game, required this.mission, required this.onPaste});
  final Game game;
  final Mission mission;
  final void Function(String) onPaste;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Card(
        clipBehavior: Clip.antiAlias,
        child: Theme(
          data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
          child: ExpansionTile(
            leading: const Icon(Icons.check_circle, color: K.accent),
            title: Text('Mission ${mission.number}: ${mission.title}', style: const TextStyle(fontSize: 14.5)),
            childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
            expandedCrossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (final o in mission.objectives) ...[
                Text(o.prompt, style: const TextStyle(color: K.muted, fontSize: 12.5)),
                Padding(
                  padding: const EdgeInsets.only(bottom: 8, top: 2),
                  child: Text(_answer(o), style: const TextStyle(fontSize: 14)),
                ),
              ],
              for (final p in mission.debrief) ...[
                HtmlText(p, style: const TextStyle(color: K.text2, height: 1.45, fontSize: 13.5), onPaste: onPaste),
                const SizedBox(height: 6),
              ],
            ],
          ),
        ),
      ),
    );
  }

  String _answer(Objective o) {
    final a = game.state.answers[o.id];
    if (o.kind == 'choice') return o.options.where((x) => x.id == a).map((x) => x.label).firstOrNull ?? '';
    if (o.kind == 'task') return 'Done';
    return a ?? '';
  }
}
