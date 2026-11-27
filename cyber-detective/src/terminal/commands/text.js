import { command, parseFlags, toLines, fromLines, padLeft } from './util.js';
import { DOCS } from '../docs.js';
import { FsError } from '../vfs.js';
import { escapeRegex } from '../parser.js';
import { eachInput } from './files.js';

// ---------------------------------------------------------------- grep

/** GNU basic regex: bare | ( ) { } + ? are literal; their backslashed forms are special. */
function basicToJs(p) {
  const special = '|(){}+?';
  let s = '';
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '\\' && i + 1 < p.length) {
      const n = p[++i];
      s += special.includes(n) ? n : '\\' + n;
    } else if (special.includes(c)) {
      s += '\\' + c;
    } else {
      s += c;
    }
  }
  return s;
}

function buildRegex(pattern, flags) {
  let source = flags.F ? escapeRegex(pattern) : pattern;
  if (!flags.F && !flags.E) source = basicToJs(pattern);
  if (flags.w) source = `(?<![A-Za-z0-9_])(?:${source})(?![A-Za-z0-9_])`;
  if (flags.x) source = `^(?:${source})$`;
  try {
    return new RegExp(source, flags.i ? 'gi' : 'g');
  } catch {
    return new RegExp(escapeRegex(pattern), flags.i ? 'gi' : 'g');
  }
}

function walkFiles(ctx, path, err, files) {
  let r;
  try {
    r = ctx.resolve(path);
  } catch (e) {
    if (!(e instanceof FsError)) throw e;
    err(`grep: ${path}: ${e.message}`);
    return;
  }
  if (r.node.type === 'file') {
    files.push(path);
    return;
  }
  if (!ctx.vfs.can(ctx.user, r.node, 4) || !ctx.vfs.can(ctx.user, r.node, 1)) {
    err(`grep: ${path}: Permission denied`);
    return;
  }
  for (const name of Object.keys(r.node.children).sort()) {
    walkFiles(ctx, path.endsWith('/') ? path + name : `${path}/${name}`, err, files);
  }
}

export const grep = command(DOCS.grep, (io) => {
  const { ctx, out, err } = io;
  const { flags, rest } = parseFlags('grep', io.args, {
    bool: 'ivcnrRlLhHwxEFoqs',
    value: 'em',
    long: { count: 'c', 'ignore-case': 'i', 'invert-match': 'v', recursive: 'r', 'line-number': 'n', color: 'C', colour: 'C' },
  });
  let pattern = flags.e;
  if (pattern === undefined) pattern = rest.shift();
  if (pattern === undefined) {
    err('usage: grep [OPTION]... PATTERNS [FILE]...\nTry \'help grep\' for more information.');
    return 2;
  }
  const re = buildRegex(pattern, flags);
  const recursive = flags.r || flags.R;
  let files = rest;
  let code = 0;

  if (recursive) {
    const list = [];
    for (const p of files.length ? files : ['.']) walkFiles(ctx, p, err, list);
    files = list;
  } else {
    // directories are reported, not searched
    files = files.filter((f) => {
      try {
        if (f !== '-' && ctx.resolve(f).node.type === 'dir') {
          err(`grep: ${f}: Is a directory`);
          code = 2;
          return false;
        }
      } catch {
        /* reported by eachInput */
      }
      return true;
    });
  }

  const showName = !flags.h && (flags.H || files.length > 1 || recursive);
  const maxCount = flags.m !== undefined ? parseInt(flags.m, 10) : Infinity;
  let matchedAny = false;

  const ioCode = eachInput('grep', files, io, (text, name) => {
    let count = 0;
    const lines = toLines(text);
    for (let i = 0; i < lines.length && count < maxCount; i++) {
      const line = lines[i];
      re.lastIndex = 0;
      const hit = re.test(line);
      if (hit === !!flags.v) continue;
      count++;
      matchedAny = true;
      if (flags.c || flags.l || flags.L || flags.q) continue;
      if (showName) out(name, 'fname'), out(':', 'muted');
      if (flags.n) out(String(i + 1), 'lnum'), out(':', 'muted');
      if (flags.o && !flags.v) {
        re.lastIndex = 0;
        const parts = line.match(re) ?? [];
        parts.forEach((p, k) => {
          if (k) {
            if (showName) out(name, 'fname'), out(':', 'muted');
          }
          out(p, 'match');
          out('\n');
        });
        continue;
      }
      if (flags.v || !ctx.tty) {
        out(line + '\n');
      } else {
        // highlight matches when printing to the screen
        re.lastIndex = 0;
        let last = 0;
        let m;
        while ((m = re.exec(line)) !== null) {
          if (m[0] === '') {
            re.lastIndex++;
            continue;
          }
          out(line.slice(last, m.index));
          out(m[0], 'match');
          last = m.index + m[0].length;
        }
        out(line.slice(last) + '\n');
      }
    }
    if (flags.c) {
      if (showName) out(name, 'fname'), out(':', 'muted');
      out(count + '\n');
    }
    if (flags.l && count) out(name + '\n', 'fname');
    if (flags.L && !count) out(name + '\n', 'fname');
  });

  if (ioCode || code) return 2;
  return matchedAny ? 0 : 1;
});

// ---------------------------------------------------------------- wc

export const wc = command(DOCS.wc, (io) => {
  const { flags, rest } = parseFlags('wc', io.args, { bool: 'lwcm' });
  const want = flags.l || flags.w || flags.c || flags.m ? flags : { l: true, w: true, c: true };
  const rows = [];
  const total = { l: 0, w: 0, c: 0 };
  const code = eachInput('wc', rest, io, (text, name) => {
    const counts = {
      l: (text.match(/\n/g) ?? []).length,
      w: text.split(/\s+/).filter(Boolean).length,
      c: new TextEncoder().encode(text).length,
    };
    for (const k of 'lwc') total[k] += counts[k];
    rows.push({ counts, name: rest.length ? name : '' });
  });
  if (rest.length > 1) rows.push({ counts: total, name: 'total' });
  const keys = ['l', 'w', ...(want.c || want.m ? ['c'] : [])].filter((k) => want[k] || (k === 'c' && want.m));
  const single = rows.length === 1 && keys.length === 1 && !rest.length;
  const width = single ? 1 : Math.max(...rows.flatMap((r) => keys.map((k) => String(r.counts[k]).length)), 1);
  for (const r of rows) {
    const nums = keys.map((k) => padLeft(r.counts[k], width)).join(' ');
    io.out(nums + (r.name ? ' ' + r.name : '') + '\n');
  }
  return code;
});

// ---------------------------------------------------------------- sort

function fieldKey(line, k, sep) {
  if (!k) return line;
  const n = parseInt(k, 10);
  if (sep !== undefined) return line.split(sep).slice(n - 1).join(sep);
  const fields = line.trim().split(/\s+/);
  return fields.slice(n - 1).join(' ');
}

export const sort = command(DOCS.sort, (io) => {
  const { flags, rest } = parseFlags('sort', io.args, { bool: 'rnufb', value: 'kt' });
  let all = [];
  const code = eachInput('sort', rest, io, (text) => {
    all = all.concat(toLines(text));
  });
  const key = (l) => {
    let s = fieldKey(l, flags.k, flags.t);
    if (flags.f) s = s.toLowerCase();
    return s;
  };
  const cmp = flags.n
    ? (a, b) => (parseFloat(key(a)) || 0) - (parseFloat(key(b)) || 0) || (a < b ? -1 : a > b ? 1 : 0)
    : (a, b) => {
        const ka = key(a);
        const kb = key(b);
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      };
  all.sort(cmp);
  if (flags.r) all.reverse();
  if (flags.u) all = all.filter((l, i) => i === 0 || cmp(all[i - 1], l) !== 0);
  io.out(fromLines(all));
  return code;
});

// ---------------------------------------------------------------- uniq

export const uniq = command(DOCS.uniq, (io) => {
  const { flags, rest } = parseFlags('uniq', io.args, { bool: 'cdui' });
  const input = rest.slice(0, 1);
  let lines = [];
  const code = eachInput('uniq', input, io, (text) => {
    lines = toLines(text);
  });
  const groups = [];
  for (const l of lines) {
    const prev = groups[groups.length - 1];
    const same = prev && (flags.i ? prev.line.toLowerCase() === l.toLowerCase() : prev.line === l);
    if (same) prev.count++;
    else groups.push({ line: l, count: 1 });
  }
  for (const g of groups) {
    if (flags.d && g.count < 2) continue;
    if (flags.u && g.count > 1) continue;
    io.out((flags.c ? padLeft(g.count, 7) + ' ' : '') + g.line + '\n');
  }
  return code;
});

// ---------------------------------------------------------------- cut

function parseList(spec) {
  const ranges = [];
  for (const part of spec.split(',')) {
    const m = /^(\d*)(-?)(\d*)$/.exec(part);
    if (!m || (m[1] === '' && m[3] === '')) return null;
    const from = m[1] ? parseInt(m[1], 10) : 1;
    const to = m[2] ? (m[3] ? parseInt(m[3], 10) : Infinity) : from;
    if (from < 1) return null;
    ranges.push([from, to]);
  }
  return (n) => ranges.some(([a, b]) => n >= a && n <= b);
}

export const cut = command(DOCS.cut, (io) => {
  const { flags, rest } = parseFlags('cut', io.args, { value: 'dfc', bool: 's' });
  const listSpec = flags.f ?? flags.c;
  if (!listSpec) {
    io.err('cut: you must specify a list of fields (-f) or characters (-c)');
    return 1;
  }
  const pick = parseList(listSpec);
  if (!pick) {
    io.err(`cut: invalid field list: '${listSpec}'`);
    return 1;
  }
  const delim = flags.d ?? '\t';
  if (flags.d !== undefined && delim.length !== 1) {
    io.err('cut: the delimiter must be a single character');
    return 1;
  }
  return eachInput('cut', rest, io, (text) => {
    const out = [];
    for (const line of toLines(text)) {
      if (flags.c) {
        out.push([...line].filter((_, i) => pick(i + 1)).join(''));
        continue;
      }
      if (!line.includes(delim)) {
        if (!flags.s) out.push(line);
        continue;
      }
      out.push(
        line
          .split(delim)
          .filter((_, i) => pick(i + 1))
          .join(delim),
      );
    }
    io.out(fromLines(out));
  });
});
