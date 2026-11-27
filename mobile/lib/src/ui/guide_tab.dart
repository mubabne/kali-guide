import 'package:flutter/material.dart';

import '../game/game.dart';
import '../terminal/docs.dart';
import 'html_text.dart';
import 'theme.dart';

/// The Field Guide: every supported command with examples to paste.
class GuideTab extends StatefulWidget {
  const GuideTab({super.key, required this.game, required this.onPaste, this.focus});
  final Game game;
  final void Function(String) onPaste;

  /// A command to open and scroll to (set when a chip in the Case tab is tapped).
  final ValueNotifier<String?>? focus;

  @override
  State<GuideTab> createState() => _GuideTabState();
}

class _GuideTabState extends State<GuideTab> {
  final Map<String, GlobalKey> _keys = {};
  final Map<String, ExpansibleController> _controllers = {};

  @override
  void initState() {
    super.initState();
    widget.focus?.addListener(_jump);
  }

  @override
  void dispose() {
    widget.focus?.removeListener(_jump);
    super.dispose();
  }

  void _jump() {
    final name = widget.focus?.value;
    if (name == null) return;
    final key = name.split(' ').first;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _controllers[key]?.expand();
      final c = _keys[key]?.currentContext;
      if (c != null && c.mounted) {
        Scrollable.ensureVisible(c, duration: const Duration(milliseconds: 300));
      }
      widget.focus?.value = null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final current = widget.game.mission.number;
    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 14, 14, 28),
      children: [
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: K.panel,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: K.amber.withValues(alpha: 0.5)),
          ),
          child: const HtmlText(
            '<b>About this terminal.</b> It is a simulation running on your phone, not Kali Linux and not a real shell. '
            'It works on a built-in, fictional filesystem and supports the commands below (a documented subset of their '
            'real Linux options). Tap any example to paste it into the terminal.',
            style: TextStyle(color: K.text2, height: 1.45, fontSize: 13.5),
          ),
        ),
        const SizedBox(height: 14),
        for (final s in guideSections) ...[
          Row(children: [
            Expanded(child: Text(s.title, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700))),
            if (s.mission > 0)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                decoration: BoxDecoration(
                  color: s.mission > current ? K.panel2 : K.okBg,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text('Mission ${s.mission}',
                    style: TextStyle(fontSize: 11.5, color: s.mission > current ? K.muted : K.accent)),
              ),
          ]),
          const SizedBox(height: 8),
          for (final name in s.names) _entry(name),
          const SizedBox(height: 14),
        ],
        const Text('Shell features', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        for (final f in const [
          '<code>a | b</code> pipe: output of a becomes input of b',
          '<code>&gt; file</code> write output to a file (overwrite), <code>&gt;&gt; file</code> append',
          '<code>2&gt;/dev/null</code> discard error messages',
          '<code>a ; b</code> run both, <code>a &amp;&amp; b</code> run b only if a worked',
          '<code>"quotes"</code> keep spaces together, <code>*.log</code> matches many names',
          '<code>~</code> your home directory, <code>..</code> the parent directory, <code>.</code> here',
        ])
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: HtmlText('• $f', style: const TextStyle(color: K.text2, height: 1.45, fontSize: 14)),
          ),
      ],
    );
  }

  Widget _entry(String name) {
    final d = docs[name];
    if (d == null) return const SizedBox.shrink();
    final key = _keys.putIfAbsent(name, GlobalKey.new);
    final controller = _controllers.putIfAbsent(name, ExpansibleController.new);
    return Padding(
      key: key,
      padding: const EdgeInsets.only(bottom: 6),
      child: Card(
        clipBehavior: Clip.antiAlias,
        child: Theme(
          data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
          child: ExpansionTile(
            controller: controller,
            dense: true,
            title: Text.rich(TextSpan(children: [
              TextSpan(text: name, style: const TextStyle(fontFamily: mono, color: K.cyan, fontWeight: FontWeight.w700)),
              TextSpan(text: '  ${d.summary.split('. ').first.replaceFirst(RegExp(r'\.$'), '')}',
                  style: const TextStyle(color: K.text2, fontSize: 13)),
            ])),
            childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
            expandedCrossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(d.summary, style: const TextStyle(height: 1.45)),
              const SizedBox(height: 8),
              Text.rich(TextSpan(children: [
                const TextSpan(text: 'Usage: ', style: TextStyle(color: K.muted)),
                TextSpan(text: d.usage, style: const TextStyle(fontFamily: mono, color: K.text)),
              ])),
              if (d.examples.isNotEmpty) ...[
                const SizedBox(height: 8),
                for (final (cmd, why) in d.examples)
                  InkWell(
                    onTap: pastable.contains(cmd.split(' ').first) ? () => widget.onPaste(cmd) : null,
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 5),
                      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        const Icon(Icons.terminal, size: 15, color: K.accent),
                        const SizedBox(width: 6),
                        Expanded(
                          child: Text.rich(TextSpan(children: [
                            TextSpan(text: cmd, style: const TextStyle(fontFamily: mono, color: K.accent, fontSize: 13.5)),
                            if (why.isNotEmpty) TextSpan(text: '   # $why', style: const TextStyle(color: K.muted, fontSize: 12.5)),
                          ])),
                        ),
                      ]),
                    ),
                  ),
              ],
              if (d.notes != null) ...[
                const SizedBox(height: 6),
                Text('Note: ${d.notes}', style: const TextStyle(color: K.text2, fontSize: 13, height: 1.4)),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class NotesTab extends StatefulWidget {
  const NotesTab({super.key, required this.game});
  final Game game;

  @override
  State<NotesTab> createState() => _NotesTabState();
}

class _NotesTabState extends State<NotesTab> {
  late final TextEditingController _c = TextEditingController(text: widget.game.state.notes);

  @override
  void didUpdateWidget(NotesTab old) {
    super.didUpdateWidget(old);
    if (_c.text != widget.game.state.notes) _c.text = widget.game.state.notes;
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 14, 14, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Investigator notes', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          const SizedBox(height: 4),
          const HtmlText(
            'Saved automatically on this device. You can also write files in the terminal, e.g. '
            '<code>echo "lead: 203.0.113.47" &gt;&gt; ~/findings.txt</code>',
            style: TextStyle(color: K.text2, fontSize: 13.5, height: 1.4),
          ),
          const SizedBox(height: 10),
          Expanded(
            child: TextField(
              controller: _c,
              expands: true,
              maxLines: null,
              textAlignVertical: TextAlignVertical.top,
              keyboardType: TextInputType.multiline,
              style: const TextStyle(height: 1.45, fontSize: 14.5),
              onChanged: widget.game.setNotes,
              decoration: const InputDecoration(
                contentPadding: EdgeInsets.all(12),
                hintText: 'Write down what you find as you go: times, accounts, addresses, file paths, and why they matter.\n\n'
                    'Example:\n02:14  tbrandt login from 203.0.113.47 (outside!)',
              ),
            ),
          ),
        ],
      ),
    );
  }
}
