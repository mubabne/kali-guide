// Virtual filesystem with Unix-style ownership and permission checks.
// Nodes are plain objects so the whole tree serialises to JSON for localStorage.
//
// node = { type: 'file' | 'dir', mode, owner, group, mtime, atime, ctime,
//          content?: string, size?: number, children?: { [name]: node } }

export const ERR = {
  ENOENT: 'No such file or directory',
  ENOTDIR: 'Not a directory',
  EACCES: 'Permission denied',
  EISDIR: 'Is a directory',
  EEXIST: 'File exists',
  EPERM: 'Operation not permitted',
  ENOTEMPTY: 'Directory not empty',
  EINVAL_MOVE: 'Invalid argument: cannot move a directory into itself',
};

export class FsError extends Error {
  constructor(code) {
    super(ERR[code] ?? code);
    this.code = code;
  }
}

export function splitPath(path) {
  return path.split('/').filter((p) => p && p !== '.');
}

/** Lexically resolve `path` against `cwd` into an absolute, normalised path. */
export function absolutePath(path, cwd = '/') {
  const parts = path.startsWith('/') ? [] : splitPath(cwd);
  for (const part of splitPath(path)) {
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return '/' + parts.join('/');
}

export function basename(path) {
  const parts = splitPath(path);
  return parts.length ? parts[parts.length - 1] : '/';
}

export function dirname(abs) {
  const parts = splitPath(abs);
  parts.pop();
  return '/' + parts.join('/');
}

export class VFS {
  /**
   * @param {object} root  root directory node
   * @param {() => string} clock  returns "YYYY-MM-DD HH:MM:SS" for new timestamps
   */
  constructor(root, clock = () => '2026-03-15 09:30:00') {
    this.root = root;
    this.clock = clock;
    this.dirty = false;
    this.listeners = new Set();
  }

  toJSON() {
    return this.root;
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  touched() {
    this.dirty = true;
    for (const fn of this.listeners) fn();
  }

  // ---------- accounts (read from /etc/passwd and /etc/group on the virtual disk) ----------

  readSystemFile(path) {
    const node = this.getNode(path);
    return node && node.type === 'file' ? node.content : '';
  }

  users() {
    const groups = this.groups();
    const out = new Map();
    for (const line of this.readSystemFile('/etc/passwd').split('\n')) {
      const f = line.split(':');
      if (f.length < 7) continue;
      const [name, , uid, gid, gecos, home, shell] = f;
      const primary = [...groups.values()].find((g) => g.gid === Number(gid));
      const member = [...groups.values()].filter((g) => g.members.includes(name) && g !== primary);
      out.set(name, {
        name,
        uid: Number(uid),
        gid: Number(gid),
        gecos,
        home,
        shell,
        primaryGroup: primary?.name ?? String(gid),
        groups: [primary?.name ?? String(gid), ...member.map((g) => g.name)],
      });
    }
    return out;
  }

  groups() {
    const out = new Map();
    for (const line of this.readSystemFile('/etc/group').split('\n')) {
      const f = line.split(':');
      if (f.length < 4) continue;
      out.set(f[0], { name: f[0], gid: Number(f[2]), members: f[3] ? f[3].split(',') : [] });
    }
    return out;
  }

  user(name) {
    return this.users().get(name) ?? null;
  }

  // ---------- permissions ----------

  /** want: 4 = read, 2 = write, 1 = execute/search */
  can(user, node, want) {
    if (user.uid === 0) {
      if (want === 1 && node.type === 'file') return (node.mode & 0o111) !== 0;
      return true;
    }
    let shift = 0;
    if (node.owner === user.name) shift = 6;
    else if (user.groups.includes(node.group)) shift = 3;
    return ((node.mode >> shift) & want) === want;
  }

  // ---------- lookup ----------

  /** Raw lookup by absolute path, no permission checks (used by game logic). */
  getNode(abs) {
    let node = this.root;
    for (const part of splitPath(abs)) {
      if (part === '..') continue;
      if (!node || node.type !== 'dir') return null;
      node = node.children[part];
    }
    return node ?? null;
  }

  /**
   * Resolve a path as `user` would, enforcing search (x) permission on every
   * directory walked through. Returns { abs, node, parent, name } or throws FsError.
   * With { allowMissing: true }, a missing final component returns node = null.
   */
  resolve(path, cwd, user, { allowMissing = false } = {}) {
    const abs = absolutePath(path, cwd);
    const parts = splitPath(abs);
    let node = this.root;
    let parent = null;
    for (let i = 0; i < parts.length; i++) {
      if (node.type !== 'dir') throw new FsError('ENOTDIR');
      if (!this.can(user, node, 1)) throw new FsError('EACCES');
      parent = node;
      node = node.children[parts[i]];
      if (!node) {
        if (allowMissing && i === parts.length - 1) {
          return { abs, node: null, parent, name: parts[i] };
        }
        throw new FsError('ENOENT');
      }
    }
    // a trailing slash on a file ("notes.txt/") is an error in Linux
    if (path.endsWith('/') && node.type !== 'dir' && path !== '/') throw new FsError('ENOTDIR');
    return { abs, node, parent, name: parts[parts.length - 1] ?? '/' };
  }

  readFile(path, cwd, user) {
    const { node } = this.resolve(path, cwd, user);
    if (node.type === 'dir') throw new FsError('EISDIR');
    if (!this.can(user, node, 4)) throw new FsError('EACCES');
    return node.content ?? '';
  }

  listDir(path, cwd, user) {
    const r = this.resolve(path, cwd, user);
    if (r.node.type !== 'dir') throw new FsError('ENOTDIR');
    if (!this.can(user, r.node, 4)) throw new FsError('EACCES');
    return r;
  }

  // ---------- mutation ----------

  newNode(type, user, extra = {}) {
    const now = this.clock();
    return {
      type,
      mode: type === 'dir' ? 0o755 : 0o644,
      owner: user.name,
      group: user.primaryGroup,
      mtime: now,
      atime: now,
      ctime: now,
      ...(type === 'dir' ? { children: {} } : { content: '' }),
      ...extra,
    };
  }

  writeFile(path, content, cwd, user, { append = false } = {}) {
    const r = this.resolve(path, cwd, user, { allowMissing: true });
    if (r.abs === '/dev/null') return;
    const now = this.clock();
    if (r.node) {
      if (r.node.type === 'dir') throw new FsError('EISDIR');
      if (!this.can(user, r.node, 2)) throw new FsError('EACCES');
      r.node.content = append ? (r.node.content ?? '') + content : content;
      delete r.node.size;
      r.node.mtime = r.node.ctime = now;
    } else {
      if (!this.can(user, r.parent, 2) || !this.can(user, r.parent, 1)) throw new FsError('EACCES');
      r.parent.children[r.name] = this.newNode('file', user, { content });
      r.parent.mtime = r.parent.ctime = now;
    }
    this.touched();
  }

  touch(path, cwd, user) {
    const r = this.resolve(path, cwd, user, { allowMissing: true });
    if (r.node) {
      if (!this.can(user, r.node, 2) && r.node.owner !== user.name && user.uid !== 0) throw new FsError('EACCES');
      r.node.mtime = r.node.atime = r.node.ctime = this.clock();
      this.touched();
      return;
    }
    this.writeFile(path, '', cwd, user);
  }

  mkdir(path, cwd, user, { parents = false } = {}) {
    if (parents) {
      const abs = absolutePath(path, cwd);
      let sofar = '';
      for (const part of splitPath(abs)) {
        sofar += '/' + part;
        const existing = this.getNode(sofar);
        if (existing && existing.type === 'dir') continue;
        if (existing) throw new FsError('EEXIST');
        this.mkdir(sofar, '/', user);
      }
      return;
    }
    const r = this.resolve(path, cwd, user, { allowMissing: true });
    if (r.node) throw new FsError('EEXIST');
    if (!this.can(user, r.parent, 2) || !this.can(user, r.parent, 1)) throw new FsError('EACCES');
    r.parent.children[r.name] = this.newNode('dir', user);
    r.parent.mtime = r.parent.ctime = this.clock();
    this.touched();
  }

  /** May `user` unlink entry `node` from directory `parent`? (honours the sticky bit) */
  canUnlink(user, parent, node) {
    if (!this.can(user, parent, 2) || !this.can(user, parent, 1)) return false;
    if (parent.mode & 0o1000) {
      return user.uid === 0 || node.owner === user.name || parent.owner === user.name;
    }
    return true;
  }

  remove(path, cwd, user, { recursive = false } = {}) {
    const r = this.resolve(path, cwd, user);
    if (r.abs === '/') throw new FsError('EPERM');
    if (r.node.type === 'dir' && !recursive) throw new FsError('EISDIR');
    if (!this.canUnlink(user, r.parent, r.node)) throw new FsError('EACCES');
    if (r.node.type === 'dir') this.assertRemovableTree(r.node, user);
    delete r.parent.children[r.name];
    r.parent.mtime = r.parent.ctime = this.clock();
    this.touched();
  }

  assertRemovableTree(dir, user) {
    const names = Object.keys(dir.children);
    if (!names.length) return;
    if (!this.can(user, dir, 4) || !this.can(user, dir, 2) || !this.can(user, dir, 1)) throw new FsError('EACCES');
    for (const name of names) {
      const child = dir.children[name];
      if (child.type === 'dir') this.assertRemovableTree(child, user);
    }
  }

  chmod(path, mode, cwd, user) {
    const { node } = this.resolve(path, cwd, user);
    if (user.uid !== 0 && node.owner !== user.name) throw new FsError('EPERM');
    node.mode = mode & 0o7777;
    node.ctime = this.clock();
    this.touched();
    return node;
  }

  copy(src, dest, cwd, user) {
    const s = this.resolve(src, cwd, user);
    if (s.node.type === 'dir') throw new FsError('EISDIR');
    if (!this.can(user, s.node, 4)) throw new FsError('EACCES');
    let d = this.resolve(dest, cwd, user, { allowMissing: true });
    if (d.node && d.node.type === 'dir') {
      d = this.resolve(absolutePath(s.name, d.abs), '/', user, { allowMissing: true });
    }
    if (d.node === s.node) throw new Error(`'${src}' and '${dest}' are the same file`);
    const content = s.node.content ?? '';
    if (d.node) {
      this.writeFile(d.abs, content, '/', user);
      if (s.node.size) d.node.size = s.node.size;
    } else {
      if (!this.can(user, d.parent, 2) || !this.can(user, d.parent, 1)) throw new FsError('EACCES');
      d.parent.children[d.name] = this.newNode('file', user, {
        content,
        mode: s.node.mode & 0o777 & ~0o022,
        ...(s.node.size ? { size: s.node.size } : {}),
      });
      d.parent.mtime = d.parent.ctime = this.clock();
      this.touched();
    }
  }

  move(src, dest, cwd, user) {
    const s = this.resolve(src, cwd, user);
    if (s.abs === '/') throw new FsError('EPERM');
    let d = this.resolve(dest, cwd, user, { allowMissing: true });
    if (d.node && d.node.type === 'dir') {
      d = this.resolve(absolutePath(s.name, d.abs), '/', user, { allowMissing: true });
    }
    if (d.abs === s.abs) return;
    if (s.node.type === 'dir' && (d.abs + '/').startsWith(s.abs + '/')) throw new FsError('EINVAL_MOVE');
    if (!this.canUnlink(user, s.parent, s.node)) throw new FsError('EACCES');
    if (!this.can(user, d.parent, 2) || !this.can(user, d.parent, 1)) throw new FsError('EACCES');
    if (d.node && d.node.type === 'dir') throw new FsError('EISDIR');
    delete s.parent.children[s.name];
    d.parent.children[d.name] = s.node;
    const now = this.clock();
    s.parent.mtime = d.parent.mtime = now;
    s.node.ctime = now;
    this.touched();
  }
}

export function fileSize(node) {
  if (node.type === 'dir') return 4096;
  return node.size ?? new TextEncoder().encode(node.content ?? '').length;
}

export function modeString(node) {
  const m = node.mode;
  const t = node.type === 'dir' ? 'd' : '-';
  const rwx = (bits, special, specialChar) => {
    const r = bits & 4 ? 'r' : '-';
    const w = bits & 2 ? 'w' : '-';
    let x = bits & 1 ? 'x' : '-';
    if (special) x = bits & 1 ? specialChar : specialChar.toUpperCase();
    return r + w + x;
  };
  return (
    t +
    rwx((m >> 6) & 7, m & 0o4000, 's') +
    rwx((m >> 3) & 7, m & 0o2000, 's') +
    rwx(m & 7, m & 0o1000, 't')
  );
}

export function octal(mode, width = 3) {
  return (mode & 0o7777).toString(8).padStart(width, '0');
}
