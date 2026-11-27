import { command, parseFlags, applyMode } from './util.js';
import { DOCS } from '../docs.js';
import { FsError, fileSize, modeString, octal } from '../vfs.js';

// ---------------------------------------------------------------- stat

function statFormat(fmt, info) {
  return fmt.replace(/%(.)/g, (m, c) => {
    switch (c) {
      case 'a':
        return octal(info.node.mode, 1).replace(/^0+(?=\d)/, '');
      case 'A':
        return modeString(info.node);
      case 'U':
        return info.node.owner;
      case 'G':
        return info.node.group;
      case 'u':
        return String(info.uid);
      case 'g':
        return String(info.gid);
      case 'n':
        return info.label;
      case 's':
        return String(fileSize(info.node));
      case 'F':
        return info.node.type === 'dir' ? 'directory' : 'regular file';
      case 'x':
        return info.node.atime;
      case 'y':
        return info.node.mtime;
      case 'z':
        return info.node.ctime;
      case '%':
        return '%';
      default:
        return m;
    }
  });
}

export const stat = command(DOCS.stat, ({ args, ctx, out, err }) => {
  const { flags, rest } = parseFlags('stat', args, { value: 'c', long: { format: 'c' } });
  if (!rest.length) {
    err("stat: missing operand\nTry 'help stat' for usage.");
    return 1;
  }
  const users = ctx.vfs.users();
  const groups = ctx.vfs.groups();
  let code = 0;
  for (const p of rest) {
    let r;
    try {
      r = ctx.resolve(p);
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      err(`stat: cannot statx '${p}': ${e.message}`);
      code = 1;
      continue;
    }
    const n = r.node;
    const info = { node: n, label: p, uid: users.get(n.owner)?.uid ?? '?', gid: groups.get(n.group)?.gid ?? '?' };
    if (flags.c !== undefined) {
      out(statFormat(flags.c, info) + '\n');
      continue;
    }
    const size = fileSize(n);
    const type = n.type === 'dir' ? 'directory' : 'regular file';
    out(`  File: ${p}\n`);
    out(`  Size: ${String(size).padEnd(12)} Blocks: ${String(Math.ceil(size / 512)).padEnd(10)} IO Block: 4096   ${type}\n`);
    out('Access: (');
    out(`${octal(n.mode, 4)}/${modeString(n)}`, 'hl');
    out(`)  Uid: (${String(info.uid).padStart(5)}/${n.owner.padStart(8)})   Gid: (${String(info.gid).padStart(5)}/${n.group.padStart(8)})\n`);
    out(`Access: ${n.atime}.000000000 +0000\n`);
    out(`Modify: ${n.mtime}.000000000 +0000\n`);
    out(`Change: ${n.ctime}.000000000 +0000\n`);
    out(' Birth: -\n');
  }
  return code;
});

// ---------------------------------------------------------------- chmod

export const chmod = command(DOCS.chmod, ({ args, ctx, err }) => {
  // modes like "-w" or "o-rw" look like options, so parse by hand
  let recursive = false;
  const rest = [];
  for (const a of args) {
    if (a === '-R' && !rest.length) recursive = true;
    else rest.push(a);
  }
  if (rest.length < 2) {
    err(rest.length ? `chmod: missing operand after '${rest[0]}'` : 'chmod: missing operand');
    err("Try 'help chmod' for usage.");
    return 1;
  }
  const [spec, ...targets] = rest;
  if (applyMode(spec, 0) === null) {
    err(`chmod: invalid mode: '${spec}'`);
    return 1;
  }
  let code = 0;
  const apply = (path) => {
    let r;
    try {
      r = ctx.resolve(path);
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      err(`chmod: cannot access '${path}': ${e.message}`);
      code = 1;
      return;
    }
    const mode = applyMode(spec, r.node.mode, r.node.type === 'dir');
    try {
      ctx.vfs.chmod(path, mode, ctx.cwd, ctx.user);
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      err(`chmod: changing permissions of '${path}': ${e.message}`);
      if (e.code === 'EPERM' && ctx.user.uid !== 0) {
        err(`  (only the owner, ${r.node.owner}, or root can change this file's permissions)`);
      }
      code = 1;
      return;
    }
    if (recursive && r.node.type === 'dir') {
      for (const child of Object.keys(r.node.children)) apply(path.replace(/\/$/, '') + '/' + child);
    }
  };
  for (const t of targets) apply(t);
  return code;
});

// ---------------------------------------------------------------- identity

function lookupUser(ctx, name, cmd, err) {
  const u = name ? ctx.vfs.user(name) : ctx.user;
  if (!u) err(`${cmd}: '${name}': no such user`);
  return u;
}

export const id = command(DOCS.id, ({ args, ctx, out, err }) => {
  const { flags, rest } = parseFlags('id', args, { bool: 'ugGn' });
  const u = lookupUser(ctx, rest[0], 'id', err);
  if (!u) return 1;
  const groups = ctx.vfs.groups();
  const gid = (g) => groups.get(g)?.gid ?? '?';
  if (flags.u) return out((flags.n ? u.name : u.uid) + '\n');
  if (flags.g) return out((flags.n ? u.primaryGroup : u.gid) + '\n');
  if (flags.G) return out(u.groups.map((g) => (flags.n ? g : gid(g))).join(' ') + '\n');
  out(
    `uid=${u.uid}(${u.name}) gid=${u.gid}(${u.primaryGroup}) groups=` +
      u.groups.map((g) => `${gid(g)}(${g})`).join(',') +
      '\n',
  );
});

export const groupsCmd = command(DOCS.groups, ({ args, ctx, out, err }) => {
  const names = args.length ? args : [null];
  let code = 0;
  for (const n of names) {
    const u = lookupUser(ctx, n, 'groups', err);
    if (!u) {
      code = 1;
      continue;
    }
    out((n ? `${n} : ` : '') + u.groups.join(' ') + '\n');
  }
  return code;
});

export const whoami = command(DOCS.whoami, ({ ctx, out }) => out(ctx.user.name + '\n'));

// ---------------------------------------------------------------- passwd / usermod

const SHADOW = '/etc/shadow';

function shadowEntries(ctx) {
  return ctx.vfs
    .readSystemFile(SHADOW)
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split(':'));
}

function writeShadow(ctx, entries) {
  // Root edits the file through the normal write path so permissions still apply.
  ctx.vfs.writeFile(SHADOW, entries.map((e) => e.join(':')).join('\n') + '\n', '/', ctx.user);
}

function epochDays(days) {
  const d = new Date(Number(days) * 86400000);
  return d.toISOString().slice(0, 10);
}

function setLock(ctx, name, lock, cmd, out, err) {
  if (ctx.user.uid !== 0) {
    err(`${cmd}: Permission denied.`);
    err(`  (changing another account needs root, try: sudo ${cmd} ${lock ? '-l' : '-u'} ${name})`);
    return 1;
  }
  const entries = shadowEntries(ctx);
  const e = entries.find((x) => x[0] === name);
  if (!e) {
    err(`${cmd}: user '${name}' does not exist`);
    return 1;
  }
  if (lock && !e[1].startsWith('!')) e[1] = '!' + e[1];
  if (!lock && e[1].startsWith('!')) {
    if (e[1] === '!') {
      err(`${cmd}: unlocking the password would result in a passwordless account.`);
      return 1;
    }
    e[1] = e[1].slice(1);
  }
  writeShadow(ctx, entries);
  if (cmd === 'passwd') out(`passwd: password ${lock ? 'changed' : 'unlocked'}.\n`);
  if (lock) out(`[sim] ${name}'s password hash in /etc/shadow now starts with "!", so password logins will fail.\n`, 'sys');
  return 0;
}

export const passwd = command(DOCS.passwd, ({ args, ctx, out, err }) => {
  const { flags, rest } = parseFlags('passwd', args, { bool: 'luSd' });
  const name = rest[0] ?? ctx.user.name;
  if (flags.l || flags.u) return setLock(ctx, name, !!flags.l, 'passwd', out, err);
  if (flags.S) {
    if (ctx.user.uid !== 0 && name !== ctx.user.name) {
      err('passwd: Permission denied.');
      return 1;
    }
    const e = shadowEntries(ctx).find((x) => x[0] === name);
    if (!e) {
      err(`passwd: user '${name}' does not exist`);
      return 1;
    }
    const status = e[1].startsWith('!') || e[1] === '*' ? 'L' : e[1] === '' ? 'NP' : 'P';
    out(`${name} ${status} ${epochDays(e[2])} ${e[3]} ${e[4]} ${e[5]} ${e[6] || -1}\n`);
    return 0;
  }
  err('passwd: changing passwords interactively is not part of this simulation.');
  err('Supported: passwd -S user (status), passwd -l user (lock), passwd -u user (unlock).');
  return 1;
});

export const usermod = command(DOCS.usermod, ({ args, ctx, out, err }) => {
  const { flags, rest } = parseFlags('usermod', args, { bool: 'LU' });
  if ((!flags.L && !flags.U) || !rest[0]) {
    err('usage: usermod -L user | usermod -U user   (other usermod options are not simulated)');
    return 2;
  }
  return setLock(ctx, rest[0], !!flags.L, 'usermod', out, err);
});
