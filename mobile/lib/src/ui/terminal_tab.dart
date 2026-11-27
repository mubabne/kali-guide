import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../game/game.dart';
import 'theme.dart';

/// The terminal's input line, shared so the Case and Guide tabs can paste into it.
class TermInput {
  final controller = TextEditingController();
  final focus = FocusNode();
  int? historyIndex;
  String draft = '';

  void set(String text) {
    controller.value = TextEditingValue(text: text, selection: TextSelection.collapsed(offset: text.length));
  }

  void dispose() {
    controller.dispose();
    focus.dispose();
  }
}

class TerminalTab extends StatefulWidget {
  const TerminalTab({super.key, required this.game, required this.input});
  final Game game;
  final TermInput input;

  @override
  State<TerminalTab> createState() => _TerminalTabState();
}

class _TerminalTabState extends State<TerminalTab> {
  final _scroll = ScrollController();
  int _seen = -1;

  Game get game => widget.game;
  TermInput get input => widget.input;

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  void _toEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) _scroll.jumpTo(_scroll.position.maxScrollExtent);
    });
  }

  void _submit() {
    final line = input.controller.text;
    input.controller.clear();
    input.historyIndex = null;
    input.draft = '';
    game.runLine(line);
    input.focus.requestFocus();
  }

  void _history(int dir) {
    final h = game.state.shell.history;
    if (h.isEmpty) return;
    if (dir < 0) {
      if (input.historyIndex == null) {
        input.draft = input.controller.text;
        input.historyIndex = h.length;
      }
      input.historyIndex = (input.historyIndex! - 1).clamp(0, h.length - 1);
      input.set(h[input.historyIndex!]);
    } else {
      if (input.historyIndex == null) return;
      input.historyIndex = input.historyIndex! + 1;
      if (input.historyIndex! >= h.length) {
        input.historyIndex = null;
        input.set(input.draft);
      } else {
        input.set(h[input.historyIndex!]);
      }
    }
  }

  void _tab() {
    final v = input.controller.value;
    final caret = v.selection.isValid ? v.selection.baseOffset : v.text.length;
    final r = game.complete(v.text, caret);
    if (r != null) {
      input.controller.value = TextEditingValue(text: r.$1, selection: TextSelection.collapsed(offset: r.$2));
    }
  }

  void _cancel() {
    game.echoCancelled(input.controller.text);
    input.controller.clear();
    input.historyIndex = null;
  }

  void _insert(String s) {
    final v = input.controller.value;
    final sel = v.selection.isValid ? v.selection : TextSelection.collapsed(offset: v.text.length);
    final text = v.text.replaceRange(sel.start, sel.end, s);
    input.controller.value = TextEditingValue(text: text, selection: TextSelection.collapsed(offset: sel.start + s.length));
    HapticFeedback.selectionClick();
  }

  Widget _block(TermBlock b) {
    final spans = <TextSpan>[];
    if (b.kind == 'echo') {
      spans.addAll(_promptSpans(b.prompt ?? ''));
      spans.add(TextSpan(text: b.spans.first.$1, style: termStyle(null)));
    } else {
      for (final (text, cls) in b.spans) {
        spans.add(TextSpan(text: text, style: termStyle(cls)));
      }
    }
    final pad = b.kind == 'note' ? const EdgeInsets.symmetric(vertical: 3) : const EdgeInsets.only(top: 2);
    return Padding(padding: pad, child: SelectableText.rich(TextSpan(children: spans)));
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Listenable.merge([game, termFont]),
      builder: (context, _) {
        if (game.blocks.length != _seen) {
          _seen = game.blocks.length;
          _toEnd();
        }
        return Container(
          color: K.termBg,
          child: Column(
            children: [
              Expanded(
                child: GestureDetector(
                  onTap: () => input.focus.requestFocus(),
                  child: ListView.builder(
                    controller: _scroll,
                    padding: const EdgeInsets.fromLTRB(10, 10, 10, 6),
                    itemCount: game.blocks.length,
                    itemBuilder: (context, i) => _block(game.blocks[i]),
                  ),
                ),
              ),
              Container(
                decoration: const BoxDecoration(
                  color: K.bg2,
                  border: Border(top: BorderSide(color: K.line)),
                ),
                padding: const EdgeInsets.fromLTRB(10, 4, 4, 0),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    Flexible(
                      flex: 0,
                      child: ConstrainedBox(
                        constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.5),
                        // The full user@host prompt is in the scrollback; keep the input line roomy.
                        child: Text.rich(
                          TextSpan(children: [
                            TextSpan(
                              text: game.shell.promptCwd(),
                              style: termStyle(null).copyWith(color: K.cyan, fontWeight: FontWeight.w700),
                            ),
                            TextSpan(text: r'$ ', style: termStyle(null).copyWith(color: K.text2)),
                          ]),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ),
                    Expanded(
                      child: TextField(
                        controller: input.controller,
                        focusNode: input.focus,
                        autocorrect: false,
                        enableSuggestions: false,
                        smartQuotesType: SmartQuotesType.disabled,
                        smartDashesType: SmartDashesType.disabled,
                        textCapitalization: TextCapitalization.none,
                        keyboardType: TextInputType.visiblePassword, // no predictive text on most keyboards
                        textInputAction: TextInputAction.send,
                        onSubmitted: (_) => _submit(),
                        style: termStyle(null).copyWith(fontSize: termFont.value + 1.5),
                        cursorColor: K.accent,
                        decoration: const InputDecoration(
                          filled: false,
                          border: InputBorder.none,
                          enabledBorder: InputBorder.none,
                          focusedBorder: InputBorder.none,
                          contentPadding: EdgeInsets.symmetric(horizontal: 4, vertical: 12),
                          hintText: 'type a command',
                        ),
                      ),
                    ),
                    IconButton(
                      tooltip: 'Run',
                      onPressed: _submit,
                      icon: const Icon(Icons.keyboard_return, color: K.accent),
                    ),
                  ],
                ),
              ),
              Container(
                color: K.bg2,
                height: 44,
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.fromLTRB(6, 2, 6, 6),
                  children: [
                    _key('Tab', _tab),
                    _key('↑', () => _history(-1)),
                    _key('↓', () => _history(1)),
                    _key('^C', _cancel),
                    for (final s in ['|', '/', '-', '~', '.', '*', '>', '"', "'", '2>/dev/null', '..', '&&'])
                      _key(s, () => _insert(s == '2>/dev/null' ? ' 2>/dev/null' : s)),
                    _key('clear', game.clearScreen),
                  ],
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _key(String label, VoidCallback onTap) => Padding(
        padding: const EdgeInsets.only(right: 5),
        child: Material(
          color: K.panel2,
          borderRadius: BorderRadius.circular(6),
          child: InkWell(
            borderRadius: BorderRadius.circular(6),
            onTap: onTap,
            child: Container(
              constraints: const BoxConstraints(minWidth: 40),
              alignment: Alignment.center,
              padding: const EdgeInsets.symmetric(horizontal: 10),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(6),
                border: Border.all(color: K.line2),
              ),
              child: Text(label, style: const TextStyle(fontFamily: mono, color: K.text, fontSize: 13.5)),
            ),
          ),
        ),
      );
}

List<TextSpan> _promptSpans(String prompt) {
  // "user@host:cwd$ "
  final at = prompt.indexOf(':');
  final dollar = prompt.lastIndexOf(r'$');
  if (at < 0 || dollar < at) return [TextSpan(text: prompt, style: termStyle(null))];
  final mono14 = termStyle(null);
  return [
    TextSpan(text: prompt.substring(0, at), style: mono14.copyWith(color: K.accent, fontWeight: FontWeight.w700)),
    TextSpan(text: ':', style: mono14.copyWith(color: K.text2)),
    TextSpan(text: prompt.substring(at + 1, dollar), style: mono14.copyWith(color: K.cyan, fontWeight: FontWeight.w700)),
    TextSpan(text: prompt.substring(dollar), style: mono14.copyWith(color: K.text2)),
  ];
}
