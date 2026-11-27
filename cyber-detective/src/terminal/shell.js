import { parse, ParseError, hasGlob, globToRegex, unescapePattern } from './parser.js';
import { absolutePath, splitPath, FsError } from './vfs.js';
import { COMMANDS, ALIASES, NOT_SIMULATED } from './commands/index.js';

export const PLAYER = 'investigator';
export const HOSTNAME = 'archive01';

/**
 * Executes parsed command lines against the virtual filesystem.
 * state: { cwd, oldpwd, history: string[] } is owned by the caller and persisted.
 */
export class Shell {
  constructor({ vfs, state, hooks = {} }) {
    this.vfs = vfs;
    this.state = state;
    this.hooks = hooks;
    this.sudoNoticeShown = false;
  }

  get player() {
    return this.vfs.user(PLAYER);
  }

  env(user = this.player) {
    return {
      HOME: this.player.home,
      USER: user.name,
      LOGNAME: user.name,
      PWD: this.state.cwd,
      OLDPWD: this.state.oldpwd ?? '',
      HOSTNAME,
      SHELL: '/bin/bash (simulated)',
      PATH: '/usr/local/bin:/usr/bin:/bin',
      '?': String(this.lastCode ?? 0),
    };
  }

  prompt() {
    const home = this.player.home;
    let cwd = this.state.cwd;
    if (cwd === home) cwd = '~';
    else if (cwd.startsWith(home + '/')) cwd = '~' + cwd.slice(home.length);
    return { user: PLAYER, host: HOSTNAME, cwd };
  }

  /** Run one line typed by the player. Returns { events: [{stream, text, cls}], clear } */
  run(line, { record = true } = {}) {
    const result = { events: [], clear: false };
    const trimmed = line.trim();
    if (!trimmed) return result;
    if (record) {
      const h = this.state.history;
      if (h[h.length - 1] !== trimmed) h.push(trimmed);
      if (h.length > 300) h.splice(0, h.length - 300);
    }

    let list;
    try {
      list = parse(trimmed, this.env());
    } catch (e) {
      if (e instanceof ParseError) {
        result.events.push({ stream: 'err', text: `bash: ${e.message}\n` });
        this.lastCode = 2;
        return result;
      }
      throw e;
    }

    let code = 0;
    for (let i = 0; i < list.length; i++) {
      const prev = i > 0 ? list[i - 1].next : null;
      if (prev === '&&' && code !== 0) continue;
      if (prev === '||' && code === 0) continue;
      code = this.runPipeline(list[i].pipeline, result);
      this.lastCode = code;
    }
    return result;
  }

  runPipeline(pipeline, result) {
    let stdin = '';
    let code = 0;
    for (let idx = 0; idx < pipeline.length; idx++) {
      const cmd = pipeline[idx];
      const isLast = idx === pipeline.length - 1;
      const events = [];
      const out = (text, cls) => events.push({ stream: 'out', text: String(text), cls });
      const err = (text) => events.push({ stream: 'err', text: String(text).replace(/\n?$/, '\n') });

      let user = this.player;
      let argv;
      try {
        argv = this.expand(cmd.argv, user);
      } catch (e) {
        err(`bash: ${e.message}`);
        result.events.push(...events);
        return 1;
      }

      // ---- sudo: run the rest of the command line as root ----
      if (argv[0] === 'sudo') {
        const r = this.prepareSudo(argv.slice(1), out, err);
        if (r === null) {
          result.events.push(...events);
          code = events.some((e) => e.stream === 'err') ? 1 : 0;
          stdin = '';
          continue;
        }
        user = this.vfs.user('root');
        argv = r;
      }

      // ---- redirects ----
      // Like bash, redirections are opened by the player's own shell, even after sudo.
      const shellUser = this.player;
      let outTarget = null;
      let errTarget = null;
      let mergeErr = false;
      let redirectFailed = false;
      for (const r of cmd.redirects) {
        if (r.op === '2>&1') {
          mergeErr = true;
          continue;
        }
        const target = r.target.value;
        if (r.op === '<') {
          try {
            stdin = this.vfs.readFile(target, this.state.cwd, shellUser);
          } catch (e) {
            err(`bash: ${target}: ${e.message}`);
            redirectFailed = true;
          }
        } else if (r.op === '>' || r.op === '>>') {
          outTarget = { path: target, append: r.op === '>>' };
        } else {
          errTarget = { path: target, append: r.op === '2>>' };
        }
      }
      if (redirectFailed) {
        result.events.push(...events);
        return 1;
      }
      // Bash truncates the target before the command runs.
      if (outTarget && !outTarget.append) {
        try {
          this.vfs.writeFile(outTarget.path, '', this.state.cwd, shellUser);
        } catch (e) {
          err(`bash: ${outTarget.path}: ${e.message}`);
          result.events.push(...events);
          return 1;
        }
      }

      const tty = isLast && !outTarget;
      code = this.exec(argv, { stdin, user, tty, out, err, result });

      // ---- route output ----
      let stdoutText = '';
      const shown = [];
      let stderrText = '';
      for (const e of events) {
        if (e.stream === 'out' || mergeErr) {
          stdoutText += e.text;
          if (tty) shown.push(e.stream === 'err' ? { ...e, stream: 'out', cls: 'err' } : e);
        } else if (errTarget) {
          stderrText += e.text;
        } else {
          shown.push(e);
        }
      }
      if (errTarget) {
        try {
          if (errTarget.path !== '/dev/null') {
            this.vfs.writeFile(errTarget.path, stderrText, this.state.cwd, shellUser, { append: errTarget.append });
          }
        } catch (e) {
          shown.push({ stream: 'err', text: `bash: ${errTarget.path}: ${e.message}\n` });
        }
      }
      if (outTarget) {
        try {
          this.vfs.writeFile(outTarget.path, stdoutText, this.state.cwd, shellUser, { append: true });
        } catch (e) {
          shown.push({ stream: 'err', text: `bash: ${outTarget.path}: ${e.message}\n` });
          code = 1;
        }
      }
      result.events.push(...shown);
      stdin = outTarget || isLast ? '' : stdoutText;
    }
    return code;
  }

  prepareSudo(args, out, err) {
    const me = this.player;
    if (!me.groups.includes('sudo')) {
      err(`${me.name} is not in the sudoers file. This incident will be reported.`);
      return null;
    }
    if (!args.length) {
      err('usage: sudo COMMAND [ARGS...]');
      return null;
    }
    if (args[0] === '-l') {
      out(`User ${me.name} may run the following commands on ${HOSTNAME}:\n    (ALL : ALL) ALL\n`);
      return null;
    }
    if (['-i', '-s', 'su', 'bash', 'sh', '-u'].includes(args[0])) {
      err('sudo: interactive root shells are disabled in this simulation.');
      err('Put sudo in front of each command that needs root, e.g.  sudo cat /etc/shadow');
      return null;
    }
    if (!this.sudoNoticeShown) {
      this.sudoNoticeShown = true;
      out('[sudo] Simulated: no password is asked for in this training environment.\n', 'sys');
      out('       Real sudo would prompt for your password and log this command.\n', 'sys');
    }
    return args;
  }

  exec(argv, { stdin, user, tty, out, err, result }) {
    let [name, ...args] = argv;
    if (ALIASES[name]) {
      const [real, ...pre] = ALIASES[name];
      name = real;
      args = [...pre, ...args];
    }
    const command = COMMANDS[name];
    if (!command) {
      if (NOT_SIMULATED[name]) {
        err(`${name}: ${NOT_SIMULATED[name]}`);
        return 127;
      }
      err(`${name}: command not found. Type 'help' to see the commands this simulation supports.`);
      return 127;
    }
    const shell = this;
    const ctx = {
      vfs: this.vfs,
      shell,
      user,
      tty,
      get cwd() {
        return shell.state.cwd;
      },
      env: this.env(user),
      hooks: this.hooks,
      result,
      resolve: (p, opts) => this.vfs.resolve(p, this.state.cwd, user, opts),
      readFile: (p) => this.vfs.readFile(p, this.state.cwd, user),
      abs: (p) => absolutePath(p, this.state.cwd),
    };
    try {
      const code = command.run({ name, args, stdin, ctx, out, err });
      return code ?? 0;
    } catch (e) {
      if (e instanceof FsError) {
        err(`${name}: ${e.message}`);
        return 1;
      }
      console.error(e);
      err(`${name}: internal simulation error (${e.message})`);
      return 1;
    }
  }

  /** Apply glob expansion to parsed words. */
  expand(words, user) {
    const out = [];
    for (const w of words) {
      if (w.glob && hasGlob(w.pattern)) {
        const matches = this.glob(w.pattern, user);
        if (matches.length) {
          out.push(...matches);
          continue;
        }
      }
      out.push(w.value);
    }
    return out;
  }

  glob(pattern, user) {
    const absolute = pattern.startsWith('/');
    const parts = pattern.split('/').filter(Boolean);
    let candidates = [absolute ? '/' : ''];
    const join = (prefix, name) => (prefix === '' ? name : prefix.endsWith('/') ? prefix + name : prefix + '/' + name);
    for (const part of parts) {
      const next = [];
      for (const prefix of candidates) {
        if (!hasGlob(part)) {
          next.push(join(prefix, unescapePattern(part)));
          continue;
        }
        let dir;
        try {
          dir = this.vfs.listDir(prefix === '' ? '.' : prefix, this.state.cwd, user).node;
        } catch {
          continue;
        }
        const re = globToRegex(part);
        const showHidden = part.startsWith('.');
        for (const name of Object.keys(dir.children).sort()) {
          if (name.startsWith('.') && !showHidden) continue;
          if (re.test(name)) next.push(join(prefix, name));
        }
      }
      candidates = next;
    }
    return candidates.filter((p) => {
      try {
        this.vfs.resolve(p, this.state.cwd, user);
        return true;
      } catch {
        return false;
      }
    });
  }

  /** Tab completion: returns { replaceFrom, options } for the text before the cursor. */
  complete(before) {
    const m = /(\S*)$/.exec(before);
    const token = m[1];
    const start = before.length - token.length;
    const isCommand = before.slice(0, start).trim() === '' || /(\||;|&&|sudo)\s*$/.test(before.slice(0, start));
    if (isCommand && !token.includes('/')) {
      const names = [...Object.keys(COMMANDS), ...Object.keys(ALIASES)].filter((n) => n.startsWith(token)).sort();
      return { start, token, options: names.map((n) => ({ text: n, dir: false })) };
    }
    let expanded = token;
    if (token === '~' || token.startsWith('~/')) expanded = this.player.home + token.slice(1);
    const slash = expanded.lastIndexOf('/');
    const dirPart = slash === -1 ? '' : expanded.slice(0, slash + 1);
    const base = slash === -1 ? expanded : expanded.slice(slash + 1);
    let dir;
    try {
      dir = this.vfs.listDir(dirPart || '.', this.state.cwd, this.player).node;
    } catch {
      return { start, token, options: [] };
    }
    const tokenDir = slash === -1 ? '' : token.slice(0, token.lastIndexOf('/') + 1);
    const options = Object.keys(dir.children)
      .filter((n) => n.startsWith(base) && (base.startsWith('.') || !n.startsWith('.')))
      .sort()
      .map((n) => ({ text: tokenDir + n, name: n, dir: dir.children[n].type === 'dir' }));
    return { start, token, options };
  }

  setCwd(abs) {
    this.state.oldpwd = this.state.cwd;
    this.state.cwd = abs;
  }
}

export { splitPath };
