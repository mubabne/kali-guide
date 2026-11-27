import { command, applyMode } from './util.js';
import { DOCS } from '../docs.js';
import { FsError } from '../vfs.js';
import { globToRegex } from '../parser.js';

const VALUE_TESTS = new Set(['-name', '-iname', '-type', '-perm', '-user', '-group', '-maxdepth', '-mindepth', '-path']);
const FLAG_TESTS = new Set(['-empty', '-print', '-readable', '-writable']);

function parsePerm(spec) {
  let kind = 'exact';
  let s = spec;
  if (s.startsWith('-')) {
    kind = 'all';
    s = s.slice(1);
  } else if (s.startsWith('/')) {
    kind = 'any';
    s = s.slice(1);
  }
  const mode = applyMode(s, 0);
  if (mode === null) return null;
  return { kind, mode };
}

/** Parse find arguments into { paths, tests, maxdepth, mindepth } or throw a message string. */
function parseArgs(args) {
  const paths = [];
  let i = 0;
  while (i < args.length && !args[i].startsWith('-') && args[i] !== '!' && args[i] !== '(') paths.push(args[i++]);
  const tests = [];
  let maxdepth = Infinity;
  let mindepth = 0;
  let negate = false;
  for (; i < args.length; i++) {
    const a = args[i];
    if (a === '!' || a === '-not') {
      negate = !negate;
      continue;
    }
    if (a === '-a' || a === '-and') continue;
    if (a === '-o' || a === '-or' || a === '(' || a === ')') {
      throw `find: '${a}' is not supported in this simulation (tests are always combined with AND)`;
    }
    if (FLAG_TESTS.has(a)) {
      if (a !== '-print') tests.push({ test: a, negate });
      negate = false;
      continue;
    }
    if (!VALUE_TESTS.has(a)) {
      if (a.startsWith('-')) throw `find: unknown predicate '${a}'\nTry 'help find' for the supported tests.`;
      throw `find: paths must precede expression: '${a}'`;
    }
    const v = args[++i];
    if (v === undefined) throw `find: missing argument to '${a}'`;
    if (a === '-maxdepth' || a === '-mindepth') {
      const n = parseInt(v, 10);
      if (Number.isNaN(n) || n < 0) throw `find: invalid argument '${v}' to '${a}'`;
      if (a === '-maxdepth') maxdepth = n;
      else mindepth = n;
      continue;
    }
    if (a === '-type' && !['f', 'd'].includes(v)) throw `find: unknown argument to -type: ${v} (this simulation has f and d)`;
    let value = v;
    if (a === '-perm') {
      value = parsePerm(v);
      if (!value) throw `find: invalid mode '${v}'`;
    }
    if (a === '-name' || a === '-path') value = globToRegex(v);
    if (a === '-iname') value = new RegExp(globToRegex(v.toLowerCase()).source);
    tests.push({ test: a, value, negate });
    negate = false;
  }
  return { paths: paths.length ? paths : ['.'], tests, maxdepth, mindepth };
}

function matches(ctx, t, node, name, path) {
  switch (t.test) {
    case '-name':
      return t.value.test(name);
    case '-iname':
      return t.value.test(name.toLowerCase());
    case '-path':
      return new RegExp(t.value.source.replace(/\[\^\/\]\*/g, '.*')).test(path);
    case '-type':
      return (t.value === 'd') === (node.type === 'dir');
    case '-user':
      return node.owner === t.value;
    case '-group':
      return node.group === t.value;
    case '-empty':
      return node.type === 'dir' ? Object.keys(node.children).length === 0 : (node.size ?? (node.content ?? '').length) === 0;
    case '-readable':
      return ctx.vfs.can(ctx.user, node, 4);
    case '-writable':
      return ctx.vfs.can(ctx.user, node, 2);
    case '-perm': {
      const m = node.mode & 0o7777;
      if (t.value.kind === 'exact') return m === t.value.mode;
      if (t.value.kind === 'all') return (m & t.value.mode) === t.value.mode;
      return t.value.mode === 0 || (m & t.value.mode) !== 0;
    }
    default:
      return true;
  }
}

export const find = command(DOCS.find, ({ args, ctx, out, err }) => {
  let spec;
  try {
    spec = parseArgs(args);
  } catch (msg) {
    if (typeof msg !== 'string') throw msg;
    err(msg);
    return 1;
  }
  let code = 0;

  const visit = (path, node, name, depth) => {
    if (depth >= spec.mindepth && spec.tests.every((t) => matches(ctx, t, node, name, path) !== t.negate)) {
      out(path + '\n', node.type === 'dir' ? 'dir' : undefined);
    }
    if (node.type !== 'dir' || depth >= spec.maxdepth) return;
    if (!ctx.vfs.can(ctx.user, node, 4) || !ctx.vfs.can(ctx.user, node, 1)) {
      err(`find: '${path}': Permission denied`);
      code = 1;
      return;
    }
    for (const child of Object.keys(node.children).sort()) {
      const childPath = path.endsWith('/') ? path + child : `${path}/${child}`;
      visit(childPath, node.children[child], child, depth + 1);
    }
  };

  for (const p of spec.paths) {
    let r;
    try {
      r = ctx.resolve(p);
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      err(`find: '${p}': ${e.message}`);
      code = 1;
      continue;
    }
    visit(p, r.node, r.name, 0);
  }
  return code;
});
