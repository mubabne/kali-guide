import { describe, it, beforeEach } from 'node:test';
import { expect } from './expect.js';
import { tokenize, parse, ParseError } from '../src/terminal/parser.js';
import { Shell } from '../src/terminal/shell.js';
import { VFS } from '../src/terminal/vfs.js';
import { buildWorld, PATHS } from '../src/game/world.js';
import { MISSIONS, checkObjective, isLocked, fileMode } from '../src/game/missions.js';

function newGame() {
  const vfs = new VFS(buildWorld(), () => '2026-03-15 09:31:00');
  const state = { cwd: PATHS.home, oldpwd: null, history: [] };
  const shell = new Shell({ vfs, state, hooks: { hint: () => 'a hint' } });
  const run = (line) => {
    const r = shell.run(line);
    const out = r.events.filter((e) => e.stream === 'out').map((e) => e.text).join('');
    const err = r.events.filter((e) => e.stream === 'err').map((e) => e.text).join('');
    return { out, err, code: shell.lastCode, clear: r.clear };
  };
  return { vfs, state, shell, run };
}

describe('parser', () => {
  it('handles quotes, escapes and variables', () => {
    const t = tokenize(`grep "Failed password" 'a b' c\\ d $HOME`, { HOME: '/home/x' });
    expect(t.map((x) => x.value)).toEqual(['grep', 'Failed password', 'a b', 'c d', '/home/x']);
  });
  it('builds pipelines and lists', () => {
    const list = parse('a | b -x > out; c && d');
    expect(list).toHaveLength(3);
    expect(list[0].pipeline).toHaveLength(2);
    expect(list[0].pipeline[1].redirects[0].op).toBe('>');
    expect(list[1].next).toBe('&&');
  });
  it('treats 2>/dev/null as a redirect, but not the "2" in arguments', () => {
    const [{ pipeline }] = parse('head -n 2 file 2>/dev/null');
    expect(pipeline[0].argv.map((w) => w.value)).toEqual(['head', '-n', '2', 'file']);
    expect(pipeline[0].redirects[0]).toMatchObject({ op: '2>' });
  });
  it('reports syntax errors', () => {
    expect(() => parse('ls |')).toThrow(ParseError);
    expect(() => parse('| ls')).toThrow(ParseError);
    expect(() => parse('echo "open')).toThrow(ParseError);
  });
  it('marks unquoted globs only', () => {
    const [a, b] = tokenize(`*.log "*.log"`);
    expect(a.glob).toBe(true);
    expect(b.glob).toBe(false);
  });
});

describe('filesystem and permissions', () => {
  let g;
  beforeEach(() => (g = newGame()));

  it('starts at home and navigates relative and absolute paths', () => {
    expect(g.run('pwd').out).toBe('/home/investigator\n');
    g.run('cd inbox');
    expect(g.run('pwd').out).toBe('/home/investigator/inbox\n');
    g.run('cd ../../../cases/IR-0315');
    expect(g.run('pwd').out).toBe('/cases/IR-0315\n');
    g.run('cd -');
    expect(g.state.cwd).toBe('/home/investigator/inbox');
    g.run('cd');
    expect(g.state.cwd).toBe('/home/investigator');
  });

  it('hides dotfiles unless -a', () => {
    expect(g.run('ls /tmp').out).not.toContain('.cache');
    expect(g.run('ls -a /tmp').out).toContain('.cache');
  });

  it('enforces read permission and sudo works', () => {
    expect(g.run('cat /etc/shadow').err).toContain('Permission denied');
    expect(g.run('cat /home/tbrandt/.bash_history').err).toContain('Permission denied');
    expect(g.run('sudo cat /etc/shadow').out).toContain('tbrandt:');
  });

  it('only the owner or root can chmod', () => {
    const r = g.run(`chmod 640 ${PATHS.exposed}`);
    expect(r.err).toContain('Operation not permitted');
    expect(fileMode(g.vfs, PATHS.exposed)).toBe(0o666);
    g.run(`sudo chmod o-rw,g-w ${PATHS.exposed}`);
    expect(fileMode(g.vfs, PATHS.exposed)).toBe(0o640);
  });

  it('protects evidence from deletion without root and honours the sticky bit', () => {
    expect(g.run('rm /cases/IR-0315/evidence/badge_export.csv').err).toContain('Permission denied');
    expect(g.run(`rm ${PATHS.stagedCopy}`).err).toContain('Permission denied');
    expect(g.vfs.getNode(PATHS.stagedCopy)).not.toBeNull();
  });

  it('redirects write real files and sudo does not elevate redirects', () => {
    g.run('echo first > notes.txt');
    g.run('echo second >> notes.txt');
    expect(g.run('cat notes.txt').out).toBe('first\nsecond\n');
    expect(g.run('sudo echo x > /etc/motd').err).toContain('Permission denied');
    expect(g.run('wc -l < notes.txt').out.trim()).toBe('2');
  });

  it('expands globs against the virtual filesystem', () => {
    const out = g.run('ls /var/log/*.log').out;
    expect(out).toContain('/var/log/auth.log');
    expect(out).toContain('/var/log/egress.log');
  });

  it('unknown commands do not crash', () => {
    expect(g.run('nmap 10.0.0.1').err).toContain('not part of this browser simulation');
    expect(g.run('frobnicate').err).toContain('command not found');
  });
});

describe('full case walkthrough using only real command output', () => {
  const g = newGame();
  const world = { vfs: g.vfs };
  const answer = (id, value) => {
    const obj = MISSIONS.flatMap((m) => m.objectives).find((o) => o.id === id);
    return checkObjective(obj, value, world);
  };

  it('mission 1: briefing facts', () => {
    const b = g.run('cat /cases/IR-0315/briefing.txt').out;
    const system = /Affected system:\s+(\S+)/.exec(b)[1];
    const reported = /Reported:\s+\S+ (\d\d:\d\d)/.exec(b)[1];
    const evidence = /FIRST EVIDENCE LOCATION\s+(\S+)/.exec(b)[1];
    expect(answer('m1-system', system).ok).toBe(true);
    expect(answer('m1-reported', reported).ok).toBe(true);
    expect(answer('m1-evidence', evidence).ok).toBe(true);
  });

  it('mission 2: logins', () => {
    const count = g.run('grep "Failed password for tbrandt" /var/log/auth.log | wc -l').out.trim();
    expect(count).toBe('12');
    const accepted = g.run('grep Accepted /var/log/auth.log | grep -v "from 10.20."').out.trim().split('\n');
    expect(accepted).toHaveLength(1);
    const m = /^Mar 15 (\d\d:\d\d):\d\d .* for (\S+) from (\S+)/.exec(accepted[0]);
    expect(answer('m2-account', m[2]).ok).toBe(true);
    expect(answer('m2-ip', m[3]).ok).toBe(true);
    expect(answer('m2-login', m[1]).ok).toBe(true);
    const closed = g.run('grep 203.0.113.47 /var/log/auth.log | tail -n 1').out;
    expect(answer('m2-logout', /(\d\d:\d\d):\d\d/.exec(closed)[1]).ok).toBe(true);
    expect(answer('m2-ip', '10.20.3.22').msg).toContain('inside the observatory');
  });

  it('mission 3: exposed file', () => {
    const found = g.run('find /srv -perm 666 2>/dev/null');
    expect(found.out).toBe(`${PATHS.exposed}\n`);
    expect(found.err).toBe('');
    expect(g.run('find /srv -perm 666').err).toContain("find: '/srv/research/aurora_spectra': Permission denied");
    const st = g.run(`stat -c "%a %x" ${PATHS.exposed}`).out.trim();
    const [mode, , time] = st.split(' ');
    expect(answer('m3-path', PATHS.exposed).ok).toBe(true);
    expect(answer('m3-mode', mode).ok).toBe(true);
    expect(answer('m3-atime', time).ok).toBe(true);
    expect(g.run('id tbrandt').out).not.toContain('research');
    expect(answer('m3-class', 'other').ok).toBe(true);
    expect(answer('m3-class', 'group').ok).toBe(false);
  });

  it('mission 4: the transfer', () => {
    const hist = g.run('cat /cases/IR-0315/evidence/tbrandt.bash_history').out;
    expect(hist).toContain('mkdir /tmp/.cache');
    const counts = g.run(`cut -d" " -f4 /var/log/egress.log | sort | uniq -c | sort -n | head -n 1`).out;
    expect(counts).toMatch(/^\s+1 dst=/);
    const line = g.run('grep "uid=1003" /var/log/egress.log | grep -v "dst=10.20."').out.trim();
    const dest = /dst=([\d.]+):/.exec(line)[1];
    const time = /T(\d\d:\d\d)/.exec(line)[1];
    expect(answer('m4-staging', '/tmp/.cache/').ok).toBe(true);
    expect(answer('m4-dest', dest).ok).toBe(true);
    expect(answer('m4-time', time).ok).toBe(true);
    expect(answer('m4-theo', 'victim').ok).toBe(true);
    expect(g.run('grep Theo /cases/IR-0315/evidence/badge_export.csv | tail -n 1').out).toContain('2026-03-14T18:05:37');
  });

  it('mission 5: live fixes are checked against state', () => {
    expect(answer('m5-chmod').ok).toBe(false);
    expect(answer('m5-lock').ok).toBe(false);
    g.run(`sudo chmod 660 ${PATHS.exposed}`);
    expect(answer('m5-chmod').msg).toContain('"Other" is closed');
    g.run(`sudo chmod 640 ${PATHS.exposed}`);
    expect(g.run(`ls -l ${PATHS.exposed}`).out).toMatch(/^-rw-r----- 1 iokafor research 118407331 Mar 12 16:20/);
    expect(answer('m5-chmod').ok).toBe(true);
    expect(g.run('passwd -l tbrandt').err).toContain('Permission denied');
    g.run('sudo passwd -l tbrandt');
    expect(isLocked(g.vfs, 'tbrandt')).toBe(true);
    expect(g.run('sudo passwd -S tbrandt').out).toMatch(/^tbrandt L /);
    expect(answer('m5-lock').ok).toBe(true);
    // the snapshot still shows the original exposure
    expect(g.run('cat /cases/IR-0315/snapshot/lantern_ls.txt').out).toContain('-rw-rw-rw- 1 iokafor research 118407331');
  });

  it('survives a JSON round trip (localStorage)', () => {
    const copy = new VFS(JSON.parse(JSON.stringify(g.vfs.root)));
    expect(fileMode(copy, PATHS.exposed)).toBe(0o640);
    expect(isLocked(copy, 'tbrandt')).toBe(true);
  });
});
