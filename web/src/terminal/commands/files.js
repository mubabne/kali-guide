import { command, parseFlags, toLines, fromLines } from './util.js';
import { DOCS } from '../docs.js';
import { FsError } from '../vfs.js';

/** Read each named file (or stdin when none). Calls onText(text, name) for readable inputs. */
export function eachInput(cmd, files, { stdin, ctx, err }, onText) {
  let code = 0;
  if (!files.length) {
    onText(stdin, '(standard input)');
    return code;
  }
  for (const f of files) {
    if (f === '-') {
      onText(stdin, '(standard input)');
      continue;
    }
    try {
      onText(ctx.readFile(f), f);
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      err(`${cmd}: ${f}: ${e.message}`);
      code = 1;
    }
  }
  return code;
}

export const cat = command(DOCS.cat, (io) => {
  const { flags, rest } = parseFlags('cat', io.args, { bool: 'nA' });
  let n = 0;
  return eachInput('cat', rest, io, (text) => {
    if (!flags.n) {
      io.out(text);
      return;
    }
    const lines = toLines(text).map((l) => `${String(++n).padStart(6)}\t${l}`);
    io.out(fromLines(lines));
  });
});

function headTail(which) {
  return command(DOCS[which], (io) => {
    const { flags, rest } = parseFlags(which, io.args, { value: 'n', numeric: true, bool: 'qv' });
    const spec = flags.n ?? '10';
    const fromStart = which === 'tail' && spec.startsWith('+');
    const count = parseInt(spec.replace(/^[+-]/, ''), 10);
    if (Number.isNaN(count)) {
      io.err(`${which}: invalid number of lines: '${spec}'`);
      return 1;
    }
    const multi = rest.length > 1;
    let first = true;
    return eachInput(which, rest, io, (text, name) => {
      const lines = toLines(text);
      let pick;
      if (which === 'head') pick = lines.slice(0, count);
      else if (fromStart) pick = lines.slice(Math.max(count - 1, 0));
      else pick = count === 0 ? [] : lines.slice(-count);
      if (multi && !flags.q) {
        io.out(`${first ? '' : '\n'}==> ${name} <==\n`);
      }
      first = false;
      io.out(fromLines(pick));
    });
  });
}
export const head = headTail('head');
export const tail = headTail('tail');

export const echo = command(DOCS.echo, ({ args, out }) => {
  let i = 0;
  let newline = true;
  let escapes = false;
  while (i < args.length && /^-[neE]+$/.test(args[i])) {
    if (args[i].includes('n')) newline = false;
    if (args[i].includes('e')) escapes = true;
    i++;
  }
  let text = args.slice(i).join(' ');
  if (escapes) text = text.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\\\/g, '\\');
  out(text + (newline ? '\n' : ''));
});

function fsCommand(name, doc, spec, action) {
  return command(doc, ({ args, ctx, err }) => {
    const { flags, rest } = parseFlags(name, args, spec);
    if (!rest.length) {
      err(`${name}: missing operand\nTry 'help ${name}' for usage.`);
      return 1;
    }
    let code = 0;
    for (const target of rest) {
      try {
        action(ctx, target, flags);
      } catch (e) {
        if (!(e instanceof FsError)) throw e;
        if (flags.f && e.code === 'ENOENT') continue;
        err(`${name}: ${describe(name, target, e)}`);
        code = 1;
      }
    }
    return code;
  });
}

function describe(name, target, e) {
  if (name === 'mkdir') return `cannot create directory '${target}': ${e.message}`;
  if (name === 'rm') {
    if (e.code === 'EISDIR') return `cannot remove '${target}': Is a directory (use rm -r)`;
    return `cannot remove '${target}': ${e.message}`;
  }
  if (name === 'touch') return `cannot touch '${target}': ${e.message}`;
  return `${target}: ${e.message}`;
}

export const touch = fsCommand('touch', DOCS.touch, {}, (ctx, t) => ctx.vfs.touch(t, ctx.cwd, ctx.user));

export const mkdir = fsCommand('mkdir', DOCS.mkdir, { bool: 'pv' }, (ctx, t, flags) =>
  ctx.vfs.mkdir(t, ctx.cwd, ctx.user, { parents: !!flags.p }),
);

export const rm = fsCommand('rm', DOCS.rm, { bool: 'rRfiv' }, (ctx, t, flags) => {
  const abs = ctx.abs(t);
  if (abs === ctx.cwd || ctx.cwd.startsWith(abs + '/')) {
    // allowed in Linux, but it leaves the shell in a deleted folder; keep beginners safe
    throw new FsError('EPERM');
  }
  ctx.vfs.remove(t, ctx.cwd, ctx.user, { recursive: !!(flags.r || flags.R) });
});

function twoPath(name, doc, action) {
  return command(doc, ({ args, ctx, err }) => {
    const { rest } = parseFlags(name, args, { bool: 'fivp' });
    if (rest.length < 2) {
      err(`${name}: missing destination file operand\nTry 'help ${name}' for usage.`);
      return 1;
    }
    const dest = rest[rest.length - 1];
    let code = 0;
    for (const src of rest.slice(0, -1)) {
      try {
        action(ctx, src, dest);
      } catch (e) {
        if (e instanceof FsError) {
          err(`${name}: cannot ${name === 'cp' ? 'copy' : 'move'} '${src}': ${e.message}`);
        } else {
          err(`${name}: ${e.message}`);
        }
        code = 1;
      }
    }
    return code;
  });
}

export const cp = twoPath('cp', DOCS.cp, (ctx, s, d) => ctx.vfs.copy(s, d, ctx.cwd, ctx.user));
export const mv = twoPath('mv', DOCS.mv, (ctx, s, d) => {
  const abs = ctx.abs(s);
  if (abs === ctx.cwd || ctx.cwd.startsWith(abs + '/')) throw new FsError('EPERM');
  ctx.vfs.move(s, d, ctx.cwd, ctx.user);
});
