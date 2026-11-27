import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';

import '../terminal/commands.dart' show aliases, commands;
import 'theme.dart';

/// Names that make a `<code>` snippet tappable (it pastes into the terminal).
final Set<String> pastable = {...commands.keys, ...aliases.keys, 'sudo'};

String _decode(String s) => s
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&amp;', '&');

/// Renders the light HTML used in mission text (<b> <i> <code> <br>).
/// A <code> snippet that starts with a command becomes a tappable chip that
/// pastes it into the terminal, like the web game's linkCommands().
class HtmlText extends StatefulWidget {
  const HtmlText(this.html, {super.key, this.style, this.onPaste});
  final String html;
  final TextStyle? style;
  final void Function(String command)? onPaste;

  @override
  State<HtmlText> createState() => _HtmlTextState();
}

class _HtmlTextState extends State<HtmlText> {
  final List<TapGestureRecognizer> _taps = [];

  @override
  void dispose() {
    for (final t in _taps) {
      t.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    for (final t in _taps) {
      t.dispose();
    }
    _taps.clear();
    final base = widget.style ?? const TextStyle(color: K.text, fontSize: 15, height: 1.45);
    final spans = <InlineSpan>[];
    var bold = 0, italic = 0;
    final re = RegExp(r'<(/?)(b|strong|i|em|code|br)\s*/?>', caseSensitive: false);
    var last = 0;
    String? code;

    TextStyle style() => base.copyWith(
          fontWeight: bold > 0 ? FontWeight.w700 : null,
          fontStyle: italic > 0 ? FontStyle.italic : null,
        );

    void text(String t) {
      if (t.isEmpty) return;
      if (code != null) {
        code = code! + t;
      } else {
        spans.add(TextSpan(text: _decode(t), style: style()));
      }
    }

    void flushCode() {
      final c = _decode(code ?? '');
      code = null;
      final first = c.trim().split(RegExp(r'\s+')).first;
      final canPaste = widget.onPaste != null && pastable.contains(first);
      final recognizer = canPaste ? (TapGestureRecognizer()..onTap = () => widget.onPaste!(c.trim())) : null;
      if (recognizer != null) _taps.add(recognizer);
      spans.add(TextSpan(
        text: c,
        recognizer: recognizer,
        style: TextStyle(
          fontFamily: mono,
          fontSize: (base.fontSize ?? 15) - 1.5,
          color: canPaste ? K.accent : K.cyan,
          backgroundColor: canPaste ? K.okBg : K.bg2,
          decoration: canPaste ? TextDecoration.underline : null,
          decorationColor: K.accent.withValues(alpha: 0.5),
          fontWeight: bold > 0 ? FontWeight.w700 : null,
        ),
      ));
    }

    for (final m in re.allMatches(widget.html)) {
      text(widget.html.substring(last, m.start));
      last = m.end;
      final closing = m.group(1) == '/';
      switch (m.group(2)!.toLowerCase()) {
        case 'b' || 'strong':
          bold += closing ? -1 : 1;
        case 'i' || 'em':
          italic += closing ? -1 : 1;
        case 'code':
          if (closing) {
            flushCode();
          } else {
            code = '';
          }
        case 'br':
          text('\n');
      }
    }
    text(widget.html.substring(last));
    if (code != null) flushCode();
    return Text.rich(TextSpan(children: spans));
  }
}
