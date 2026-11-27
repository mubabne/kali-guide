// A small shell parser: quotes, escapes, $VARS, ~, globs, pipes, redirects,
// and command lists joined by ; && ||. Ported from the web game's
// src/terminal/parser.js. It never matches whole command strings.

class ParseError implements Exception {
  ParseError(this.message);
  final String message;
  @override
  String toString() => message;
}

// Longest operators first so ">>" wins over ">".
const _operators = ['2>&1', '2>>', '&&', '||', '>>', '2>', '|', '>', '<', ';'];
const _globChars = {'*', '?', '['};

/// A word token. [value] is the literal text after quote removal; [pattern]
/// is the same text with quoted glob characters escaped.
class Word {
  Word({this.value = '', this.pattern = '', this.glob = false});
  String value;
  String pattern;
  bool glob;
}

class Token {
  Token.word(Word this.word)
      : isOp = false,
        op = null;
  Token.op(String this.op)
      : isOp = true,
        word = null;
  final bool isOp;
  final String? op;
  final Word? word;
}

class Redirect {
  Redirect(this.op, this.target);
  final String op;
  final Word? target;
}

class Command {
  final List<Word> argv = [];
  final List<Redirect> redirects = [];
}

class ListItem {
  ListItem(this.pipeline, this.next);
  final List<Command> pipeline;
  String? next;
}

String? _at(String s, int i) => i >= 0 && i < s.length ? s[i] : null;

List<Token> tokenize(String input, [Map<String, String> env = const {}]) {
  final tokens = <Token>[];
  Word? word;
  var i = 0;

  Word ensure() => word ??= Word();
  void addLiteral(String text) {
    final w = ensure();
    w.value += text;
    for (final ch in text.split('')) {
      w.pattern += _globChars.contains(ch) || ch == '\\' ? '\\$ch' : ch;
    }
  }

  void flush() {
    if (word != null) tokens.add(Token.word(word!));
    word = null;
  }

  // Returns (value, nextIndex) or null when "$" is literal.
  (String, int)? readVar(int from) {
    if (_at(input, from + 1) == '{') {
      final end = input.indexOf('}', from + 2);
      if (end == -1) throw ParseError('bad substitution');
      final name = input.substring(from + 2, end);
      return (env[name] ?? '', end + 1);
    }
    final m = RegExp(r'^[A-Za-z_][A-Za-z0-9_]*|^\?').firstMatch(input.substring(from + 1));
    if (m == null) return null;
    return (env[m.group(0)!] ?? '', from + 1 + m.group(0)!.length);
  }

  while (i < input.length) {
    final c = input[i];

    if (c == ' ' || c == '\t' || c == '\n') {
      flush();
      i++;
      continue;
    }

    if (c == '#' && word == null) break; // comment to end of line

    String? op;
    for (final o in _operators) {
      if (input.startsWith(o, i)) {
        op = o;
        break;
      }
    }
    // "2>" only counts as an operator at the start of a word.
    if (op != null && !(op.startsWith('2') && word != null)) {
      flush();
      tokens.add(Token.op(op));
      i += op.length;
      continue;
    }

    if (c == "'") {
      final end = input.indexOf("'", i + 1);
      if (end == -1) throw ParseError("unexpected end of input: missing closing '");
      addLiteral(input.substring(i + 1, end));
      i = end + 1;
      continue;
    }

    if (c == '"') {
      var j = i + 1;
      final text = StringBuffer();
      while (j < input.length && input[j] != '"') {
        if (input[j] == '\\' && ['"', '\\', r'$', '`'].contains(_at(input, j + 1))) {
          text.write(input[j + 1]);
          j += 2;
        } else if (input[j] == r'$') {
          final v = readVar(j);
          if (v != null) {
            text.write(v.$1);
            j = v.$2;
          } else {
            text.write(r'$');
            j++;
          }
        } else {
          text.write(input[j++]);
        }
      }
      if (j >= input.length) throw ParseError('unexpected end of input: missing closing "');
      addLiteral(text.toString());
      i = j + 1;
      continue;
    }

    if (c == '\\') {
      if (i + 1 < input.length) addLiteral(input[i + 1]);
      i += 2;
      continue;
    }

    if (c == r'$') {
      final v = readVar(i);
      if (v != null) {
        // unquoted values are inserted literally (no word splitting here)
        addLiteral(v.$1);
        i = v.$2;
        continue;
      }
    }

    if (c == '~' && word == null) {
      final next = _at(input, i + 1);
      if (next == null || next == '/' || next == ' ' || _operators.any((o) => input.startsWith(o, i + 1))) {
        addLiteral(env['HOME'] ?? '~');
        i++;
        continue;
      }
    }

    final w = ensure();
    w.value += c;
    w.pattern += c;
    if (_globChars.contains(c)) w.glob = true;
    i++;
  }
  flush();
  return tokens;
}

/// Parses into a command list of pipelines joined by ; && ||.
List<ListItem> parse(String input, [Map<String, String> env = const {}]) {
  final tokens = tokenize(input, env);
  final list = <ListItem>[];
  var pipeline = <Command>[];
  var command = Command();

  ParseError unexpected(String t) => ParseError("syntax error near unexpected token `$t'");

  void endCommand([String? opToken]) {
    if (command.argv.isEmpty) {
      if (command.redirects.isNotEmpty) throw ParseError('missing command before redirection');
      throw unexpected(opToken ?? 'newline');
    }
    pipeline.add(command);
    command = Command();
  }

  for (var i = 0; i < tokens.length; i++) {
    final t = tokens[i];
    if (!t.isOp) {
      command.argv.add(t.word!);
      continue;
    }
    switch (t.op) {
      case '|':
        endCommand('|');
      case ';':
      case '&&':
      case '||':
        endCommand(t.op);
        list.add(ListItem(pipeline, t.op));
        pipeline = [];
      case '2>&1':
        command.redirects.add(Redirect('2>&1', null));
      default:
        // > >> < 2> 2>>
        final target = i + 1 < tokens.length ? tokens[i + 1] : null;
        if (target == null || target.isOp) throw unexpected(target?.op ?? 'newline');
        command.redirects.add(Redirect(t.op!, target.word));
        i++;
    }
  }

  if (command.argv.isNotEmpty || command.redirects.isNotEmpty) {
    endCommand();
  } else if (pipeline.isNotEmpty) {
    throw unexpected('newline'); // a trailing pipe like "ls |"
  }
  if (pipeline.isNotEmpty) {
    list.add(ListItem(pipeline, null));
  } else if (list.isNotEmpty && list.last.next == ';') {
    list.last.next = null;
  } else if (list.isNotEmpty) {
    throw unexpected('newline');
  }
  return list;
}

/// Converts a single path-segment glob (* ? [...] and \ escapes) into a RegExp.
RegExp globToRegex(String pattern) {
  final re = StringBuffer('^');
  for (var i = 0; i < pattern.length; i++) {
    final c = pattern[i];
    if (c == '\\' && i + 1 < pattern.length) {
      re.write(escapeRegex(pattern[++i]));
    } else if (c == '*') {
      re.write('[^/]*');
    } else if (c == '?') {
      re.write('[^/]');
    } else if (c == '[') {
      final end = pattern.indexOf(']', i + 2);
      if (end == -1) {
        re.write(r'\[');
      } else {
        var cls = pattern.substring(i + 1, end);
        if (cls.startsWith('!')) cls = '^${cls.substring(1)}';
        re.write('[${cls.replaceAll('\\', '\\\\')}]');
        i = end;
      }
    } else {
      re.write(escapeRegex(c));
    }
  }
  re.write(r'$');
  return RegExp(re.toString());
}

bool hasGlob(String pattern) {
  for (var i = 0; i < pattern.length; i++) {
    if (pattern[i] == '\\') {
      i++;
      continue;
    }
    if (_globChars.contains(pattern[i])) return true;
  }
  return false;
}

String unescapePattern(String pattern) => pattern.replaceAllMapped(RegExp(r'\\(.)'), (m) => m.group(1)!);

String escapeRegex(String s) => s.replaceAllMapped(RegExp(r'[.*+?^${}()|[\]\\/]'), (m) => '\\${m.group(0)}');
