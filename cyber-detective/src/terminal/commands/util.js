// Helpers shared by command handlers.

export class UsageError extends Error {}

/**
 * Minimal getopt. spec = { bool: 'abc', value: 'nd', numeric: true }
 * Supports combined flags (-la), attached values (-n5, -d,), separate values (-n 5),
 * "--" to end options, and "-5" style numbers when spec.numeric is set (stored as flags.n).
 * Options may appear anywhere (GNU style) unless spec.stopAtFirst is set.
 */
export function parseFlags(cmd, args, spec = {}) {
  const bool = spec.bool ?? '';
  const value = spec.value ?? '';
  const flags = {};
  const rest = [];
  let done = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (done || a === '-' || !a.startsWith('-') || a.length === 1) {
      rest.push(a);
      if (spec.stopAtFirst) done = true;
      continue;
    }
    if (a === '--') {
      done = true;
      continue;
    }
    if (a.startsWith('--')) {
      const [long, attached] = a.slice(2).split('=');
      const mapped = spec.long?.[long];
      if (!mapped) throw new UsageError(`${cmd}: unrecognized option '${a}'`);
      if (value.includes(mapped)) {
        const v = attached ?? args[++i];
        if (v === undefined) throw new UsageError(`${cmd}: option '--${long}' requires an argument`);
        flags[mapped] = v;
      } else flags[mapped] = true;
      continue;
    }
    if (spec.numeric && /^-\d+$/.test(a)) {
      flags.n = a.slice(1);
      continue;
    }
    for (let j = 1; j < a.length; j++) {
      const ch = a[j];
      if (bool.includes(ch)) {
        flags[ch] = true;
      } else if (value.includes(ch)) {
        let v = a.slice(j + 1);
        if (v === '') v = args[++i];
        if (v === undefined) throw new UsageError(`${cmd}: option requires an argument -- '${ch}'`);
        flags[ch] = v;
        break;
      } else {
        throw new UsageError(`${cmd}: invalid option -- '${ch}'\nTry 'help ${cmd}' for usage.`);
      }
    }
  }
  return { flags, rest };
}

/** Wrap a handler so UsageError becomes a clean error message with exit code 2. */
export function command(doc, run) {
  return {
    doc,
    run(io) {
      try {
        return run(io);
      } catch (e) {
        if (e instanceof UsageError) {
          io.err(e.message);
          return 2;
        }
        throw e;
      }
    },
  };
}

export function toLines(text) {
  if (!text) return [];
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

export function fromLines(lines) {
  return lines.length ? lines.join('\n') + '\n' : '';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-03-12 16:20:05" -> "Mar 12 16:20" (ls -l style) */
export function lsDate(ts) {
  const [d, t] = ts.split(' ');
  const [, mo, da] = d.split('-').map(Number);
  return `${MONTHS[mo - 1]} ${String(da).padStart(2, ' ')} ${t.slice(0, 5)}`;
}

/** "2026-03-12 16:20:05" -> "Sun Mar 15 09:30:00 UTC 2026" (date style) */
export function longDate(ts) {
  const [d, t] = ts.split(' ');
  const [y, mo, da] = d.split('-').map(Number);
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(Date.UTC(y, mo - 1, da)).getUTCDay()];
  return `${dow} ${MONTHS[mo - 1]} ${String(da).padStart(2, ' ')} ${t} UTC ${y}`;
}

export function humanSize(n) {
  if (n < 1024) return String(n);
  const units = ['K', 'M', 'G', 'T'];
  let v = n;
  let u = -1;
  do {
    v /= 1024;
    u++;
  } while (v >= 1024 && u < units.length - 1);
  return (v < 10 ? Math.ceil(v * 10) / 10 : Math.ceil(v)) + units[u];
}

/** Parse a chmod-style mode. Returns the new mode given the current one, or null if invalid. */
export function applyMode(spec, current, isDir = false) {
  if (/^[0-7]{1,4}$/.test(spec)) return parseInt(spec, 8);
  let mode = current;
  for (const clause of spec.split(',')) {
    const m = /^([ugoa]*)([+\-=])([rwxXst]*)$/.exec(clause);
    if (!m) return null;
    const who = m[1] === '' || m[1].includes('a') ? 'ugo' : m[1];
    let bits = 0;
    for (const p of m[3]) {
      if (p === 'r') bits |= 4;
      if (p === 'w') bits |= 2;
      if (p === 'x') bits |= 1;
      if (p === 'X' && (isDir || current & 0o111)) bits |= 1;
    }
    let special = 0;
    if (m[3].includes('t')) special |= 0o1000;
    if (m[3].includes('s')) {
      if (who.includes('u')) special |= 0o4000;
      if (who.includes('g')) special |= 0o2000;
    }
    let mask = 0;
    for (const w of who) mask |= bits << { u: 6, g: 3, o: 0 }[w];
    if (m[2] === '+') mode |= mask | special;
    else if (m[2] === '-') mode &= ~(mask | special);
    else {
      let clear = 0;
      for (const w of who) clear |= 7 << { u: 6, g: 3, o: 0 }[w];
      mode = (mode & ~clear) | mask | special;
    }
  }
  return mode;
}

export function padLeft(s, n) {
  return String(s).padStart(n, ' ');
}
