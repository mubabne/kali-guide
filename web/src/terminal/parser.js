// A small shell parser: quotes, escapes, $VARS, ~, globs, pipes, redirects,
// and command lists joined by ; && ||. It produces a structure that the shell
// executes. It never matches whole command strings.

export class ParseError extends Error {}

// Longest operators first so ">>" wins over ">".
const OPERATORS = ['2>&1', '2>>', '&&', '||', '>>', '2>', '|', '>', '<', ';'];
const GLOB_CHARS = new Set(['*', '?', '[']);

/**
 * Split a command line into word and operator tokens.
 * Words carry `value` (literal text after quote removal) and `pattern`
 * (the same text with quoted glob characters escaped) plus a `glob` flag.
 */
export function tokenize(input, env = {}) {
  const tokens = [];
  let word = null;
  let i = 0;

  const ensure = () => {
    if (!word) word = { value: '', pattern: '', glob: false };
    return word;
  };
  const addLiteral = (text) => {
    const w = ensure();
    w.value += text;
    for (const ch of text) w.pattern += GLOB_CHARS.has(ch) || ch === '\\' ? '\\' + ch : ch;
  };
  const flush = () => {
    if (word) tokens.push({ type: 'word', ...word });
    word = null;
  };
  const readVar = (from) => {
    // returns [value, nextIndex] or null when "$" is literal
    if (input[from + 1] === '{') {
      const end = input.indexOf('}', from + 2);
      if (end === -1) throw new ParseError('bad substitution');
      const name = input.slice(from + 2, end);
      return [env[name] ?? '', end + 1];
    }
    const m = /^[A-Za-z_][A-Za-z0-9_]*|^\?/.exec(input.slice(from + 1));
    if (!m) return null;
    return [env[m[0]] ?? '', from + 1 + m[0].length];
  };

  while (i < input.length) {
    const c = input[i];

    if (c === ' ' || c === '\t' || c === '\n') {
      flush();
      i++;
      continue;
    }

    if (c === '#' && !word) break; // comment to end of line

    const op = OPERATORS.find((o) => input.startsWith(o, i));
    // "2>" only counts as an operator at the start of a word (so "a2>b" is not split oddly)
    if (op && !(op.startsWith('2') && word)) {
      flush();
      tokens.push({ type: 'op', value: op });
      i += op.length;
      continue;
    }

    if (c === "'") {
      const end = input.indexOf("'", i + 1);
      if (end === -1) throw new ParseError('unexpected end of input: missing closing \'');
      addLiteral(input.slice(i + 1, end));
      i = end + 1;
      continue;
    }

    if (c === '"') {
      let j = i + 1;
      let text = '';
      while (j < input.length && input[j] !== '"') {
        if (input[j] === '\\' && ['"', '\\', '$', '`'].includes(input[j + 1])) {
          text += input[j + 1];
          j += 2;
        } else if (input[j] === '$') {
          const v = readVar(j);
          if (v) {
            text += v[0];
            j = v[1];
          } else {
            text += '$';
            j++;
          }
        } else {
          text += input[j++];
        }
      }
      if (j >= input.length) throw new ParseError('unexpected end of input: missing closing "');
      addLiteral(text);
      i = j + 1;
      continue;
    }

    if (c === '\\') {
      if (i + 1 < input.length) addLiteral(input[i + 1]);
      i += 2;
      continue;
    }

    if (c === '$') {
      const v = readVar(i);
      if (v) {
        // unquoted variable values are inserted literally (no word splitting in this simulation)
        addLiteral(v[0]);
        i = v[1];
        continue;
      }
    }

    if (c === '~' && !word) {
      const next = input[i + 1];
      if (next === undefined || next === '/' || next === ' ' || OPERATORS.some((o) => input.startsWith(o, i + 1))) {
        addLiteral(env.HOME ?? '~');
        i++;
        continue;
      }
    }

    const w = ensure();
    w.value += c;
    w.pattern += c;
    if (GLOB_CHARS.has(c)) w.glob = true;
    i++;
  }
  flush();
  return tokens;
}

/**
 * Parse into a command list:
 * [{ pipeline: [{ argv: [word...], redirects: [{op, target: word}] }], next: ';' | '&&' | '||' | null }]
 */
export function parse(input, env = {}) {
  const tokens = tokenize(input, env);
  const list = [];
  let pipeline = [];
  let command = { argv: [], redirects: [] };

  const unexpected = (t) => new ParseError(`syntax error near unexpected token \`${t}'`);

  const endCommand = (opToken) => {
    if (command.argv.length === 0) {
      if (command.redirects.length) throw new ParseError('missing command before redirection');
      throw unexpected(opToken ?? 'newline');
    }
    pipeline.push(command);
    command = { argv: [], redirects: [] };
  };

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'word') {
      command.argv.push(t);
      continue;
    }
    switch (t.value) {
      case '|':
        endCommand('|');
        break;
      case ';':
      case '&&':
      case '||':
        endCommand(t.value);
        list.push({ pipeline, next: t.value });
        pipeline = [];
        break;
      case '2>&1':
        command.redirects.push({ op: '2>&1', target: null });
        break;
      default: {
        // > >> < 2> 2>>
        const target = tokens[i + 1];
        if (!target || target.type !== 'word') throw unexpected(target ? target.value : 'newline');
        command.redirects.push({ op: t.value, target });
        i++;
      }
    }
  }

  if (command.argv.length || command.redirects.length) {
    endCommand();
  } else if (pipeline.length) {
    // a trailing pipe like "ls |"
    throw unexpected('newline');
  }
  if (pipeline.length) list.push({ pipeline, next: null });
  else if (list.length && list[list.length - 1].next === ';') list[list.length - 1].next = null;
  else if (list.length) throw unexpected('newline');
  return list;
}

/** Convert a single path-segment glob (supports * ? [...] and \ escapes) into a RegExp. */
export function globToRegex(pattern) {
  let re = '^';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\' && i + 1 < pattern.length) {
      re += escapeRegex(pattern[++i]);
    } else if (c === '*') {
      re += '[^/]*';
    } else if (c === '?') {
      re += '[^/]';
    } else if (c === '[') {
      const end = pattern.indexOf(']', i + 2);
      if (end === -1) {
        re += '\\[';
      } else {
        let cls = pattern.slice(i + 1, end);
        if (cls.startsWith('!')) cls = '^' + cls.slice(1);
        re += '[' + cls.replace(/\\/g, '\\\\') + ']';
        i = end;
      }
    } else {
      re += escapeRegex(c);
    }
  }
  return new RegExp(re + '$');
}

export function hasGlob(pattern) {
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i] === '\\') {
      i++;
      continue;
    }
    if (GLOB_CHARS.has(pattern[i])) return true;
  }
  return false;
}

export function unescapePattern(pattern) {
  return pattern.replace(/\\(.)/g, '$1');
}

export function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}
