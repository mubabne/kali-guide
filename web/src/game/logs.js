// Deterministic generation of the case's log files from the master timeline
// (see docs/CASE_DESIGN.md). A seeded PRNG keeps every build identical.

export const FACTS = {
  attackerIp: '203.0.113.47',
  exfilIp: '198.51.100.23',
  compromisedUser: 'tbrandt',
  loginTime: '2026-03-15 02:14:37',
  logoutTime: '2026-03-15 02:41:09',
  failedForTbrandt: 12,
  uploadStart: '2026-03-15 02:36:58',
  uploadBytes: 48213504,
};

function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toDate(ts) {
  return new Date(ts.replace(' ', 'T') + 'Z');
}
export function addSeconds(ts, s) {
  return new Date(toDate(ts).getTime() + s * 1000).toISOString().slice(0, 19).replace('T', ' ');
}
function fmt(ts, s = 0) {
  return addSeconds(ts, s);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function syslogStamp(ts) {
  const [d, t] = ts.split(' ');
  const [, mo, da] = d.split('-').map(Number);
  return `${MONTHS[mo - 1]} ${String(da).padStart(2, ' ')} ${t}`;
}

// ------------------------------------------------------------------ auth.log

export function buildAuthLog() {
  const rand = mulberry32(315);
  const events = [];
  let pid = 1180;
  let session = 40;
  const add = (ts, text) => events.push([ts, text]);
  const port = () => 40000 + Math.floor(rand() * 20000);

  const login = (ts, user, uid, ip, method, end) => {
    const p = pid++;
    const prt = port();
    const sid = session++;
    add(ts, `sshd[${p}]: Accepted ${method} for ${user} from ${ip} port ${prt} ssh2`);
    add(ts, `sshd[${p}]: pam_unix(sshd:session): session opened for user ${user}(uid=${uid}) by (uid=0)`);
    add(fmt(ts, 1), `systemd-logind[612]: New session ${sid} of user ${user}.`);
    if (end) {
      add(end, `sshd[${p}]: Received disconnect from ${ip} port ${prt}:11: disconnected by user`);
      add(end, `sshd[${p}]: Disconnected from user ${user} ${ip} port ${prt}`);
      add(end, `sshd[${p}]: pam_unix(sshd:session): session closed for user ${user}`);
      add(fmt(end, 1), `systemd-logind[612]: Session ${sid} logged out. Waiting for processes to exit.`);
    }
    return p;
  };
  const failed = (ts, user, ip, invalid = false) => {
    const p = pid++;
    const prt = port();
    if (invalid) add(fmt(ts, -2), `sshd[${p}]: Invalid user ${user} from ${ip} port ${prt}`);
    add(ts, `sshd[${p}]: Failed password for ${invalid ? 'invalid user ' : ''}${user} from ${ip} port ${prt} ssh2`);
    return [p, prt];
  };
  const sudo = (ts, user, pwd, cmd) =>
    add(ts, `sudo: ${user} : TTY=pts/0 ; PWD=${pwd} ; USER=root ; COMMAND=${cmd}`);

  // hourly cron noise from Mar 14 06:17 to Mar 15 09:17
  for (let h = 0; h < 28; h++) {
    const ts = fmt('2026-03-14 06:17:01', h * 3600);
    if (ts > '2026-03-15 09:27:00') break;
    const p = pid++;
    add(ts, `CRON[${p}]: pam_unix(cron:session): session opened for user root(uid=0) by (uid=0)`);
    add(ts, `CRON[${p}]: pam_unix(cron:session): session closed for user root`);
  }

  // Saturday 14 March: normal work
  login('2026-03-14 08:31:07', 'pramaswamy', 1004, '10.20.4.22', 'publickey', '2026-03-14 12:02:40');
  sudo('2026-03-14 08:40:19', 'pramaswamy', '/home/pramaswamy', '/usr/bin/systemctl status egress-monitor');
  login('2026-03-14 09:02:11', 'iokafor', 1002, '10.20.4.15', 'publickey', '2026-03-14 17:41:20');
  login('2026-03-14 09:15:33', 'tbrandt', 1003, '10.20.3.22', 'password', '2026-03-14 12:30:05');
  failed('2026-03-14 10:20:02', 'lnakamura', '10.20.4.31');
  login('2026-03-14 10:20:19', 'lnakamura', 1005, '10.20.4.31', 'password', '2026-03-14 15:55:48');
  login('2026-03-14 16:58:12', 'tbrandt', 1003, '10.20.3.22', 'password', '2026-03-14 17:49:30');
  login('2026-03-14 23:10:44', 'pramaswamy', 1004, '10.20.9.17', 'publickey', '2026-03-14 23:24:51');
  sudo('2026-03-14 23:11:02', 'pramaswamy', '/home/pramaswamy', '/usr/bin/apt update');

  // nightly backup job
  add('2026-03-15 01:00:01', `CRON[${pid}]: pam_unix(cron:session): session opened for user backup(uid=34) by (uid=0)`);
  add('2026-03-15 01:30:35', `CRON[${pid++}]: pam_unix(cron:session): session closed for user backup`);

  // Sunday 15 March 01:58: username guessing from outside
  const guesses = ['admin', 'admin', 'root', 'observatory', 'test', 'guest', 'root', 'ubuntu'];
  guesses.forEach((u, i) => {
    const ts = fmt('2026-03-15 01:58:12', i * 61 + Math.floor(rand() * 9));
    const [p, prt] = failed(ts, u, FACTS.attackerIp, u !== 'root');
    add(fmt(ts, 2), `sshd[${p}]: Connection closed by ${u === 'root' ? 'authenticating user root' : `invalid user ${u}`} ${FACTS.attackerIp} port ${prt} [preauth]`);
  });

  // 02:09-02:14: password guessing against tbrandt, then success
  for (let i = 0; i < FACTS.failedForTbrandt; i++) {
    const ts = fmt('2026-03-15 02:09:03', i * 28 + Math.floor(rand() * 4));
    failed(ts, 'tbrandt', FACTS.attackerIp);
  }
  login(FACTS.loginTime, 'tbrandt', 1003, FACTS.attackerIp, 'password', FACTS.logoutTime);

  // 04:12: unrelated internet scanner (fails, never gets in)
  const [sp, sprt] = failed('2026-03-15 04:12:51', 'root', '192.0.2.88');
  failed('2026-03-15 04:12:55', 'root', '192.0.2.88');
  add('2026-03-15 04:12:58', `sshd[${sp}]: Connection closed by authenticating user root 192.0.2.88 port ${sprt} [preauth]`);

  // Sunday morning: response
  login('2026-03-15 08:05:40', 'iokafor', 1002, '10.20.4.15', 'publickey', '2026-03-15 08:31:12');
  login('2026-03-15 08:20:15', 'pramaswamy', 1004, '10.20.4.22', 'publickey', null);
  sudo('2026-03-15 08:44:10', 'pramaswamy', '/home/pramaswamy', '/usr/bin/cp /home/tbrandt/.bash_history /cases/IR-0315/evidence/tbrandt.bash_history');
  sudo('2026-03-15 09:15:02', 'pramaswamy', '/cases/IR-0315', '/usr/bin/ls -la /srv/research/lantern');
  sudo('2026-03-15 09:15:20', 'pramaswamy', '/cases/IR-0315', '/usr/bin/stat /srv/research/lantern/orbit_solutions_v3.csv');
  login('2026-03-15 09:28:03', 'investigator', 1001, '10.20.9.31', 'publickey', null);

  events.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return events.map(([ts, text]) => `${syslogStamp(ts)} archive01 ${text}`).join('\n') + '\n';
}

// ------------------------------------------------------------------ egress.log

export function buildEgressLog() {
  const rand = mulberry32(2026);
  const rows = [];
  const add = (ts, uid, dst, proto, out, inb, dur) =>
    rows.push([ts, `${ts.replace(' ', 'T')} archive01 uid=${uid} dst=${dst} proto=${proto} bytes_out=${out} bytes_in=${inb} dur=${dur}s`]);

  // weather telemetry every 15 minutes
  for (let i = 0; ; i++) {
    const ts = fmt('2026-03-14 06:00:07', i * 900 + Math.floor(rand() * 12));
    if (ts > '2026-03-15 09:20:00') break;
    add(ts, '998(svc_weather)', '10.20.0.30:8086', 'tcp', 1800 + Math.floor(rand() * 2400), 300 + Math.floor(rand() * 300), 1);
  }
  // time sync every 2 hours
  for (let i = 0; ; i++) {
    const ts = fmt('2026-03-14 06:42:15', i * 7200);
    if (ts > '2026-03-15 09:20:00') break;
    add(ts, '0(root)', '10.20.0.5:123', 'udp', 76, 76, 0);
  }
  // internal git server
  const git = [
    ['2026-03-14 09:20:44', '1002(iokafor)', 88211, 120443, 3],
    ['2026-03-14 09:40:12', '1003(tbrandt)', 14022, 9120, 1],
    ['2026-03-14 10:31:09', '1005(lnakamura)', 40310, 220114, 2],
    ['2026-03-14 11:05:51', '1002(iokafor)', 61002, 30551, 2],
    ['2026-03-14 14:33:27', '1002(iokafor)', 210993, 41200, 4],
    ['2026-03-14 16:20:03', '1002(iokafor)', 73114, 18800, 2],
    ['2026-03-14 17:05:51', '1003(tbrandt)', 16630, 8800, 1],
    ['2026-03-15 08:10:30', '1002(iokafor)', 9011, 33004, 1],
  ];
  for (const [ts, uid, o, i, d] of git) add(ts, uid, '10.20.0.40:443', 'tcp', o, i, d);
  // package mirror during apt update
  add('2026-03-14 23:11:05', '0(root)', '10.20.0.8:80', 'tcp', 18233, 2209331, 9);
  // nightly backup: large but internal and scheduled
  add('2026-03-15 01:00:04', '34(backup)', '10.20.0.12:873', 'tcp', 6871947674, 120113, 1831);
  // the exfiltration
  add(FACTS.uploadStart, '1003(tbrandt)', `${FACTS.exfilIp}:443`, 'tcp', FACTS.uploadBytes, 3121, 46);

  rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return rows.map((r) => r[1]).join('\n') + '\n';
}

// ------------------------------------------------------------------ badge export

export function buildBadgeExport() {
  const rows = [
    ['2026-03-14T06:00:12', 'B-0450', 'Rafael Osei', 'Main Entrance', 'OUT'],
    ['2026-03-14T07:58:11', 'B-1142', 'Theo Brandt', 'Main Entrance', 'IN'],
    ['2026-03-14T08:02:40', 'B-1142', 'Theo Brandt', 'Control Room', 'IN'],
    ['2026-03-14T08:22:05', 'B-0311', 'Priya Ramaswamy', 'Main Entrance', 'IN'],
    ['2026-03-14T08:47:30', 'B-0907', 'Imani Okafor', 'Main Entrance', 'IN'],
    ['2026-03-14T09:58:19', 'B-1206', 'Leo Nakamura', 'Main Entrance', 'IN'],
    ['2026-03-14T11:20:44', 'B-0311', 'Priya Ramaswamy', 'Server Room', 'IN'],
    ['2026-03-14T11:41:02', 'B-0311', 'Priya Ramaswamy', 'Server Room', 'OUT'],
    ['2026-03-14T12:04:40', 'B-1142', 'Theo Brandt', 'Main Entrance', 'OUT'],
    ['2026-03-14T12:15:33', 'B-0311', 'Priya Ramaswamy', 'Main Entrance', 'OUT'],
    ['2026-03-14T12:41:02', 'B-1142', 'Theo Brandt', 'Main Entrance', 'IN'],
    ['2026-03-14T12:43:10', 'B-1142', 'Theo Brandt', 'Control Room', 'IN'],
    ['2026-03-14T16:10:27', 'B-1206', 'Leo Nakamura', 'Main Entrance', 'OUT'],
    ['2026-03-14T17:52:08', 'B-0907', 'Imani Okafor', 'Main Entrance', 'OUT'],
    ['2026-03-14T18:05:37', 'B-1142', 'Theo Brandt', 'Main Entrance', 'OUT'],
    ['2026-03-14T21:58:50', 'B-0450', 'Rafael Osei', 'Main Entrance', 'IN'],
    ['2026-03-15T00:30:11', 'B-0450', 'Rafael Osei', 'Control Room', 'IN'],
    ['2026-03-15T03:30:42', 'B-0450', 'Rafael Osei', 'Control Room', 'IN'],
    ['2026-03-15T06:00:09', 'B-0450', 'Rafael Osei', 'Main Entrance', 'OUT'],
    ['2026-03-15T08:01:12', 'B-0907', 'Imani Okafor', 'Main Entrance', 'IN'],
    ['2026-03-15T08:18:44', 'B-0311', 'Priya Ramaswamy', 'Main Entrance', 'IN'],
    ['2026-03-15T08:52:16', 'B-0311', 'Priya Ramaswamy', 'Server Room', 'IN'],
  ];
  return 'timestamp,badge,name,door,direction\n' + rows.map((r) => r.join(',')).join('\n') + '\n';
}
