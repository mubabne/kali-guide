import { command, parseFlags, lsDate, humanSize, padLeft } from './util.js';
import { DOCS } from '../docs.js';
import { FsError, fileSize, modeString } from '../vfs.js';

export const pwd = command(DOCS.pwd, ({ ctx, out }) => {
  out(ctx.cwd + '\n');
});

export const cd = command(DOCS.cd, ({ args, ctx, err, out }) => {
  const { rest } = parseFlags('cd', args);
  if (rest.length > 1) {
    err('cd: too many arguments');
    return 1;
  }
  let target = rest[0] ?? ctx.shell.player.home;
  if (target === '-') {
    if (!ctx.shell.state.oldpwd) {
      err('cd: OLDPWD not set');
      return 1;
    }
    target = ctx.shell.state.oldpwd;
    out(target + '\n');
  }
  try {
    const r = ctx.resolve(target);
    if (r.node.type !== 'dir') throw new FsError('ENOTDIR');
    if (!ctx.vfs.can(ctx.user, r.node, 1)) throw new FsError('EACCES');
    ctx.shell.setCwd(r.abs);
  } catch (e) {
    if (!(e instanceof FsError)) throw e;
    err(`cd: ${target}: ${e.message}`);
    return 1;
  }
  return 0;
});

function sortNames(names) {
  const key = (n) => n.replace(/^\.+/, '').toLowerCase();
  return names.sort((a, b) => key(a).localeCompare(key(b)) || a.localeCompare(b));
}

function classFor(node) {
  if (node.type === 'dir') return node.mode & 0o002 ? 'dir-world' : 'dir';
  if (node.mode & 0o111) return 'exec';
  return undefined;
}

function linkCount(node) {
  if (node.type !== 'dir') return 1;
  return 2 + Object.values(node.children).filter((c) => c.type === 'dir').length;
}

function longRows(entries, flags) {
  const rows = entries.map(({ name, node }) => ({
    name,
    node,
    mode: modeString(node),
    links: String(linkCount(node)),
    owner: node.owner,
    group: node.group,
    size: flags.h ? humanSize(fileSize(node)) : String(fileSize(node)),
    date: lsDate(node.mtime),
  }));
  const w = (k) => Math.max(...rows.map((r) => r[k].length), 0);
  const wl = w('links');
  const wo = w('owner');
  const wg = w('group');
  const ws = w('size');
  return rows.map((r) => ({
    prefix: `${r.mode} ${padLeft(r.links, wl)} ${r.owner.padEnd(wo)} ${r.group.padEnd(wg)} ${padLeft(r.size, ws)} ${r.date} `,
    name: r.name,
    node: r.node,
  }));
}

export const ls = command(DOCS.ls, ({ args, ctx, out, err }) => {
  const { flags, rest } = parseFlags('ls', args, { bool: 'lahAd1' });
  if (flags.A) flags.a = flags.a ?? 'almost';
  const targets = rest.length ? rest : ['.'];
  let code = 0;

  const files = [];
  const dirs = [];
  for (const t of targets) {
    try {
      const r = ctx.resolve(t);
      if (r.node.type === 'dir' && !flags.d) dirs.push({ label: t, r });
      else files.push({ name: t, node: r.node });
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      err(`ls: cannot access '${t}': ${e.message}`);
      code = 2;
    }
  }

  const print = (entries) => {
    if (flags.l) {
      for (const row of longRows(entries, flags)) {
        out(row.prefix);
        out(row.name, classFor(row.node));
        out('\n');
      }
    } else if (ctx.tty && !flags['1']) {
      entries.forEach(({ name, node }, i) => {
        if (i) out('  ');
        out(name, classFor(node));
      });
      if (entries.length) out('\n');
    } else {
      for (const { name } of entries) out(name + '\n');
    }
  };

  if (files.length) print(files);
  const showHeaders = targets.length > 1;
  dirs.forEach(({ label, r }, i) => {
    if (files.length || i > 0) out('\n');
    if (showHeaders) out(`${label}:\n`);
    if (!ctx.vfs.can(ctx.user, r.node, 4)) {
      err(`ls: cannot open directory '${label}': Permission denied`);
      code = 2;
      return;
    }
    let names = Object.keys(r.node.children);
    if (!flags.a) names = names.filter((n) => !n.startsWith('.'));
    names = sortNames(names);
    const entries = names.map((n) => ({ name: n, node: r.node.children[n] }));
    if (flags.a === true) {
      const parent = r.parent ?? r.node;
      entries.unshift({ name: '.', node: r.node }, { name: '..', node: parent });
    }
    if (flags.l) {
      const blocks = entries.reduce((s, e) => s + Math.ceil(fileSize(e.node) / 4096) * 4, 0);
      out(`total ${blocks}\n`);
    }
    print(entries);
  });
  return code;
});
