// The five connected missions. Text answers are checked against the facts of the
// case; Mission 5 objectives are checked against the live virtual filesystem.
// Wrong answers that reflect a common misreading get targeted feedback.

import { PATHS } from './world.js';

// ------------------------------------------------------------------ answer helpers

const strip = (s) => String(s ?? '').trim().replace(/^['"`]+|['"`]+$/g, '').trim();
const lower = (s) => strip(s).toLowerCase();
export function normPath(s) {
  let p = strip(s).replace(/\/{2,}/g, '/');
  if (p.length > 1) p = p.replace(/\/$/, '');
  return p;
}
export function normTime(s) {
  const m = /(\d{1,2})\s*[:.h]\s*(\d{2})/.exec(String(s));
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}
const ok = { ok: true };
const no = (msg) => ({ ok: false, msg });

function timeCheck(expected, near = {}, { accept = [] } = {}) {
  return (value) => {
    const t = normTime(value);
    if (!t) return no('Give the time as HH:MM, e.g. 14:05.');
    if (t === expected || accept.includes(t)) return ok;
    if (near[t]) return no(near[t]);
    return no(`${t} doesn't match the evidence. Look again at the relevant log lines.`);
  };
}

// ------------------------------------------------------------------ live-state helpers

export function fileMode(vfs, path) {
  const n = vfs.getNode(path);
  return n ? n.mode & 0o777 : null;
}

export function isLocked(vfs, user) {
  const line = vfs
    .readSystemFile(PATHS.shadow)
    .split('\n')
    .find((l) => l.startsWith(user + ':'));
  return !!line && line.split(':')[1].startsWith('!');
}

// ------------------------------------------------------------------ missions

export const MISSIONS = [
  {
    id: 'm1',
    number: 1,
    title: 'Find the case briefing',
    location: 'archive01 · /home/investigator',
    story: [
      'Sunday, 15 March 2026, 09:28. You have just logged into <b>archive01</b>, the research archive server at Halcyon Ridge Observatory. Someone has leaked unreleased research data, and you are the investigator.',
      'Your terminal starts in your <b>home directory</b>. Find the case briefing and pull out three facts.',
    ],
    learn: ['help', 'pwd', 'ls', 'cd', 'cat'],
    concept: {
      title: 'Absolute vs relative paths',
      body: '<code>/cases/IR-0315/briefing.txt</code> is <b>absolute</b>: it starts at the root <code>/</code> and works from anywhere. <code>inbox/from_priya.txt</code> is <b>relative</b>: it starts from your current directory, which <code>pwd</code> shows. <code>..</code> means "one level up".',
    },
    objectives: [
      {
        id: 'm1-system',
        kind: 'text',
        prompt: 'Which system was affected? (its hostname)',
        placeholder: 'e.g. server01',
        check: (v) => {
          const a = lower(v);
          if (a === 'archive01') return ok;
          if (a.includes('halcyon') || a.includes('observatory')) return no('That is the organisation. Which server does the briefing name?');
          if (a.includes('lantern')) return no('LANTERN is the research project. Which computer was affected?');
          return no('Not quite. The briefing lists the affected system near the top.');
        },
        why: 'The hostname tells you which machine\'s logs and files matter. Your prompt shows it too: investigator@<b>archive01</b>.',
      },
      {
        id: 'm1-reported',
        kind: 'text',
        prompt: 'At what time was the incident reported? (HH:MM)',
        placeholder: 'HH:MM',
        check: timeCheck('08:12', {
          '07:40': '07:40 is when the partner observatory emailed Dr. Okafor. When did she report it?',
          '09:28': 'That is when you logged in. Look for the "Reported" line in the briefing.',
        }),
        why: 'The report time is not the attack time. Attacks are often discovered hours or days later, so you still have to find when it really happened.',
      },
      {
        id: 'm1-evidence',
        kind: 'text',
        prompt: 'Where is the first evidence to examine? (full path)',
        placeholder: '/path/to/file',
        check: (v) => {
          const p = normPath(v);
          if (p === PATHS.authLog) return ok;
          if (p.endsWith('auth.log')) return no('Right file. Now give its absolute path, starting with "/".');
          if (p.startsWith('/cases')) return no('That folder holds statements and snapshots. The briefing names a log as the FIRST evidence location.');
          return no('The briefing has a "FIRST EVIDENCE LOCATION" section.');
        },
        why: '<code>/var/log</code> is where Linux systems keep their logs. <code>auth.log</code> records authentication: who logged in, from where, and every failure.',
      },
    ],
    hints: [
      'Type <code>ls</code> and press Enter to see what is in your home directory. Then read the welcome note: <code>cat welcome.txt</code>.',
      'Priya\'s message is inside the <code>inbox</code> folder: <code>cd inbox</code>, then <code>ls</code>, then <code>cat from_priya.txt</code>.',
      'Read the briefing with its absolute path, from anywhere: <code>cat /cases/IR-0315/briefing.txt</code>.',
    ],
    debrief: [
      'You navigated a Linux filesystem the way professionals do: <code>pwd</code> to know where you are, <code>ls</code> to look, <code>cd</code> to move, and <code>cat</code> to read.',
      'Every path is either <b>absolute</b> (starts with <code>/</code>) or <b>relative</b> (starts from where you are). Investigators prefer absolute paths in notes and reports because they mean the same thing to everyone.',
    ],
  },

  {
    id: 'm2',
    number: 2,
    title: 'Investigate the logins',
    location: '/var/log/auth.log',
    story: [
      'The authentication log holds a day and a half of activity: ordinary logins, scheduled jobs, and something else. A log is just text, one event per line, oldest at the top.',
      'Look for a <b>pattern</b>: repeated failures followed by a success. Find the account, where the attempts came from, and the time window of that session.',
    ],
    learn: ['grep', 'head', 'tail', '|', 'wc'],
    concept: {
      title: 'Reading a log line',
      body: '<code>Mar 15 02:14:37 archive01 sshd[1234]: Accepted password for <i>user</i> from <i>address</i> port 51188 ssh2</code><br>date and time · server · program[process id] · message. <code>grep</code> keeps only matching lines; a pipe <code>|</code> feeds one command\'s output into the next.',
    },
    objectives: [
      {
        id: 'm2-account',
        kind: 'text',
        prompt: 'Which account was compromised?',
        placeholder: 'username',
        check: (v) => {
          const a = lower(v);
          if (a === 'tbrandt') return ok;
          if (a === 'theo' || a === 'theo brandt') return no('That is the person. What is the account (user) name in the log?');
          if (['admin', 'root', 'test', 'guest', 'ubuntu', 'observatory'].includes(a))
            return no('Those guesses all failed, so nobody got in that way. Which account had failures followed by an "Accepted" line?');
          if (a === 'lnakamura') return no('One failure from an internal 10.20 address and then a success a few seconds later: that is a typo, which is normal.');
          return no('Search for failures and successes. Which account appears in both, from the same outside address?');
        },
        why: 'Twelve failed passwords in about five minutes, then a success from the same address: that looks like password guessing that finally worked.',
      },
      {
        id: 'm2-ip',
        kind: 'text',
        prompt: 'Which source address did the attack come from?',
        placeholder: 'IP address',
        check: (v) => {
          const a = lower(v);
          if (a === '203.0.113.47') return ok;
          if (a === '10.20.3.22') return no('10.20.3.22 is inside the observatory (10.20.x.x). Those are Theo\'s daytime logins from the control room.');
          if (a === '192.0.2.88') return no('That address failed twice at 04:12 and gave up. It never got in, so it is background noise.');
          if (a.startsWith('10.20.')) return no('10.20.x.x addresses are inside the observatory. Look for the outside address.');
          return no('Look at the "from" part of the failed and accepted lines.');
        },
        why: 'The briefing says observatory addresses are 10.20.x.x. 203.0.113.47 is outside, and it also tried common usernames like admin and root first.',
      },
      {
        id: 'm2-login',
        kind: 'text',
        prompt: 'At what time did that address log in successfully? (HH:MM)',
        placeholder: 'HH:MM',
        check: timeCheck('02:14', {
          '09:15': '09:15 on 14 March is a normal login from the control room (10.20.3.22).',
          '16:58': '16:58 on 14 March is a normal login from the control room (10.20.3.22).',
          '02:09': '02:09 is when the password guessing against this account began. When was the success?',
          '01:58': '01:58 is when the address started guessing usernames. When did it get in?',
        }),
        why: 'An "Accepted password" line is the moment the attacker had a working shell on the server.',
      },
      {
        id: 'm2-logout',
        kind: 'text',
        prompt: 'At what time did that session end? (HH:MM)',
        placeholder: 'HH:MM',
        check: timeCheck('02:41', {
          '12:30': '12:30 ends one of the daytime sessions from the control room.',
          '17:49': '17:49 ends one of the daytime sessions from the control room.',
        }),
        why: 'Now you have a <b>time window</b>, 02:14 to 02:41. Anything that happened on the server in that window deserves a close look.',
      },
    ],
    hints: [
      'Logs are plain text. Look at the newest lines with <code>tail /var/log/auth.log</code> and the oldest with <code>head /var/log/auth.log</code>.',
      'Search for failures: <code>grep "Failed password" /var/log/auth.log</code>. Which account and address keep repeating? Try <code>grep Accepted /var/log/auth.log</code> for the successes.',
      'Follow the outside address: <code>grep 203.0.113.47 /var/log/auth.log | tail -n 8</code>. Count the guesses with <code>grep "Failed password for tbrandt" /var/log/auth.log | wc -l</code>.',
    ],
    debrief: [
      '<b>What a login proves:</b> someone had Theo\'s password at 02:14. It does <i>not</i> prove that Theo was at the keyboard, or that the account was used to steal anything. Keep it as a lead.',
      'You combined commands with a pipe: one command searches, the next narrows it down or counts. That is the core skill of log analysis.',
    ],
  },

  {
    id: 'm3',
    number: 3,
    title: 'Find the exposed research file',
    location: '/srv/research',
    story: [
      'The research data lives under <code>/srv/research</code>. Theo\'s account is <b>not</b> in the research group, so it should not have been able to read LANTERN files at all.',
      'Find the sensitive file that was readable anyway, and work out exactly which permission bits allowed it.',
    ],
    learn: ['find', 'ls -l', 'stat', 'id'],
    concept: { title: 'Reading permissions', body: null, diagram: true },
    objectives: [
      {
        id: 'm3-path',
        kind: 'text',
        prompt: 'What is the full path of the exposed research file?',
        placeholder: '/srv/...',
        check: (v) => {
          const p = normPath(v);
          if (p === PATHS.exposed) return ok;
          if (p === PATHS.stagedCopy) return no('That is a copy somebody made (you will need it in Mission 4). Find the original under /srv.');
          if (p.endsWith('orbit_solutions_v3.csv')) return no('Right file. Give the absolute path from "/".');
          if (p.endsWith('orbit_solutions_v2.csv')) return no('Check its permissions with ls -l. v2 is 640, so "other" gets nothing.');
          if (p.endsWith('discovery_draft.tex')) return no('The draft is 640. Theo\'s account was refused when it tried to read it.');
          if (p.endsWith('observing_schedule.txt') || p.endsWith('star_party_2026.txt')) return no('That file is meant to be public (644 is fine for it). Look for sensitive data with too-open permissions.');
          return no('Search /srv/research for a sensitive file that everyone can read or write.');
        },
        why: 'It is embargoed research data (see the project README), yet it was readable by every account on the system.',
      },
      {
        id: 'm3-mode',
        kind: 'text',
        prompt: 'What is its numeric (octal) permission mode?',
        placeholder: 'e.g. 640',
        check: (v) => {
          const a = lower(v).replace(/^0(?=\d{3}$)/, '');
          if (a === '666' || a === 'rw-rw-rw-' || a === '-rw-rw-rw-') return ok;
          if (a === '644' || a === '640') return no('That is a safer mode, but not the one this file had. Use stat or ls -l on it (or check the snapshot).');
          return no('stat shows it as "Access: (0NNN/...)". Each digit is read 4 + write 2 + execute 1.');
        },
        why: '6 = 4 + 2 = read + write. Three sixes means owner, group <b>and everyone else</b> can read and modify it.',
      },
      {
        id: 'm3-class',
        kind: 'choice',
        prompt: 'tbrandt is neither the owner nor in the research group. Which permission class let it read the file?',
        options: [
          { id: 'owner', label: 'Owner (user) permissions', feedback: 'ls -l shows the owner is iokafor, not tbrandt.' },
          { id: 'group', label: 'Group permissions', feedback: 'Run id tbrandt. Its groups are tbrandt and observers, not research.' },
          { id: 'other', label: 'Other permissions' },
          { id: 'sudo', label: 'Administrator (sudo) rights', feedback: 'tbrandt is not in the sudo group (check id tbrandt), and the history shows no sudo.' },
        ],
        answer: 'other',
        why: 'Linux checks permissions in order: are you the owner? If not, are you in the group? If not, you get the <b>other</b> bits. Here "other" was rw-, so every account could read the file.',
      },
      {
        id: 'm3-atime',
        kind: 'text',
        prompt: 'When was the file last read (its Access time)? (HH:MM)',
        placeholder: 'HH:MM',
        check: timeCheck('02:33', {
          '16:20': '16:20 on 12 March is Modify/Change: when the pipeline wrote the content. Access is when it was last read.',
          '09:15': '09:15 is when the snapshot was taken, not a timestamp on the file itself.',
        }),
        why: '02:33 is inside the attacker\'s session (02:14 to 02:41). That links the stolen login to this file.',
      },
    ],
    hints: [
      'Explore: <code>ls /srv/research</code>, then <code>ls -l /srv/research/lantern</code>. The first column is the permission string.',
      '<code>find</code> can search by mode: <code>find /srv -perm 666</code>. Add <code>2>/dev/null</code> to hide "Permission denied" messages from folders you cannot read.',
      'Get the details: <code>stat /srv/research/lantern/orbit_solutions_v3.csv</code> (mode and Access time) and <code>id tbrandt</code> (its groups).',
    ],
    debrief: [
      'Compare two files in the same folder. The attacker also tried to read <code>discovery_draft.tex</code> (you will see it in Mission 4), but it is <code>640</code>, so "other" gets nothing, and its Access time never moved. <code>orbit_solutions_v3.csv</code> is <code>666</code>, and it was taken. The stolen password got the attacker <i>in</i>. The wrong permissions let them take the data.',
      'Dr. Okafor\'s statement and <code>pipeline/run.log</code> explain why: a "quick fix" for a failing pipeline on 12 March, never reverted. The snapshot in <code>/cases/IR-0315/snapshot/</code> preserves the original state for your report.',
    ],
  },

  {
    id: 'm4',
    number: 4,
    title: 'Trace the transfer',
    location: '/tmp · /var/log/egress.log',
    story: [
      'You know how they got in and what they could read. Now follow the data out. Priya collected a copy of the account\'s command history, and archive01 keeps an egress log of every outbound network connection.',
      'Find where the file was staged, where it was sent, and when. Then decide what the evidence really says about Theo.',
    ],
    learn: ['ls -a', 'cut', 'sort', 'uniq -c'],
    concept: {
      title: 'Hidden files and summarising',
      body: 'Names starting with a dot (<code>.cache</code>) are hidden from plain <code>ls</code>, so use <code>ls -a</code>. To find the odd one out in a big log, extract a column and count it: <code>cut -d" " -f4 file | sort | uniq -c</code>.',
    },
    objectives: [
      {
        id: 'm4-staging',
        kind: 'text',
        prompt: 'Which hidden directory was used to stage the data? (full path)',
        placeholder: '/path',
        check: (v) => {
          const p = normPath(v);
          if (p === PATHS.staging) return ok;
          if (p === '.cache' || p === 'cache') return no('Give the absolute path from "/".');
          if (p === PATHS.stagedCopy) return no('That is the file inside it. Which directory?');
          if (p === '/tmp') return no('Close: the staging directory is inside /tmp, and its name is hidden. Try ls -a /tmp.');
          return no('Read the bash history: where did the attacker mkdir and cp to?');
        },
        why: '<code>/tmp</code> is writable by every user (mode 1777), and a dot-name hides from a casual <code>ls</code>. The attacker deleted the archive but forgot the copy they made, which is evidence.',
      },
      {
        id: 'm4-dest',
        kind: 'text',
        prompt: 'To which address was the data uploaded?',
        placeholder: 'IP address',
        check: (v) => {
          const a = lower(v).replace(/:443$/, '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
          if (a === '198.51.100.23') return ok;
          if (a === '203.0.113.47') return no('That is where the attacker logged in FROM. Where did the data go TO?');
          if (a === '10.20.0.12') return no('That is the nightly backup: large, but internal, scheduled at 01:00, run by the backup account. Expected traffic.');
          if (a.startsWith('10.20.')) return no('That is an internal observatory server. Look for an outside destination.');
          return no('Check the curl line in the history, and confirm it in /var/log/egress.log.');
        },
        why: 'Two sources agree: the <code>curl -T</code> upload in the history, and the egress log line from uid 1003 (tbrandt). Corroborating evidence is much stronger than a single clue.',
      },
      {
        id: 'm4-time',
        kind: 'text',
        prompt: 'At what time did the upload start? (HH:MM)',
        placeholder: 'HH:MM',
        check: timeCheck(
          '02:36',
          {
            '01:00': '01:00 is the nightly internal backup.',
            '02:14': '02:14 is the login. When did data leave?',
            '02:33': '02:33 is when the file was read and copied. When was it sent?',
          },
          { accept: ['02:37'] },
        ),
        why: '02:36:58, inside the session window: 48,213,504 bytes (about 46 MB, the compressed file) in 46 seconds to an outside address.',
      },
      {
        id: 'm4-theo',
        kind: 'choice',
        prompt: 'Theo Brandt\'s account did all of this. What is the best-supported conclusion?',
        options: [
          { id: 'theo', label: 'Theo stole the files: it was his account.', feedback: 'Check his badge records and the login address. Was Theo physically or digitally present at 02:14?' },
          {
            id: 'victim',
            label: 'Someone used Theo\'s credentials from outside while he was away. Treat him as a likely victim, not a proven thief.',
          },
          { id: 'backup', label: 'The nightly backup leaked the data.', feedback: 'The backup goes to an internal server (10.20.0.12) and runs as the backup account, every night.' },
          { id: 'nothing', label: 'Nothing left the system: the copy is still in /tmp.', feedback: 'The copy still being there does not mean nothing was sent. The egress log shows 46 MB going out.' },
        ],
        answer: 'victim',
        why: 'Badge records show Theo left at 18:05 and never returned. He has no VPN, the login came from an outside address, and he admits reusing a password from a breached forum. An account is not a person.',
      },
    ],
    hints: [
      'Read what was typed on the account: <code>cat /cases/IR-0315/evidence/tbrandt.bash_history</code>. The daytime session ends with <code>exit</code>; what follows is the attacker.',
      'Hidden folders need <code>ls -a</code>: try <code>ls -a /tmp</code>, then <code>ls -la /tmp/.cache</code>.',
      'Summarise destinations: <code>cut -d" " -f4 /var/log/egress.log | sort | uniq -c</code>, then <code>grep tbrandt /var/log/egress.log</code>. For Theo, read <code>statement_tbrandt.txt</code> and <code>badge_export.csv</code> in the evidence folder.',
    ],
    debrief: [
      'Chain of events: password guessed, then login at 02:14, file read and copied to <code>/tmp/.cache</code> at 02:33, compressed, then <b>uploaded to 198.51.100.23 at 02:36</b>, archive deleted, logout at 02:41.',
      'You avoided the obvious but wrong conclusion. A real investigation keeps people and accounts separate until the evidence connects them.',
    ],
  },

  {
    id: 'm5',
    number: 5,
    title: 'Close the exposure',
    location: 'archive01 · as administrator',
    story: [
      'Time to stop the bleeding. Fix the file\'s permissions according to policy, and stop the stolen password from working again.',
      'Do it without destroying evidence. These objectives check the <b>real state</b> of the virtual system, so verify your fixes with <code>ls -l</code> and <code>passwd -S</code>.',
    ],
    learn: ['chmod', 'sudo', 'passwd'],
    concept: {
      title: 'Changing permissions',
      body: '<code>chmod 640 file</code> sets owner rw- (4+2), group r-- (4), other --- (0). Only the owner or root may run chmod on a file, so as the investigator you will need <code>sudo</code> to act as root for that one command.',
    },
    objectives: [
      {
        id: 'm5-chmod',
        kind: 'task',
        prompt: 'Set orbit_solutions_v3.csv to the mode required by /srv/research/POLICY.txt',
        check: (_, { vfs }) => {
          const m = fileMode(vfs, PATHS.exposed);
          if (m === null) return no('The file is missing! Reset the case if you deleted it.');
          if (m === 0o640) return ok;
          const s = m.toString(8).padStart(3, '0');
          if ((m & 0o007) === 0) return no(`Currently ${s}. "Other" is closed, good. Now match the policy exactly (group read-only).`);
          return no(`Currently ${s}. Everyone can still ${m & 0o004 ? 'read' : 'access'} it.`);
        },
        why: 'Now only iokafor can write it and only the research group can read it. A stolen non-research login would be refused, just like it was for the draft paper.',
      },
      {
        id: 'm5-lock',
        kind: 'task',
        prompt: 'Lock the compromised account so the leaked password stops working',
        check: (_, { vfs }) => (isLocked(vfs, 'tbrandt') ? ok : no('tbrandt can still log in with a password.')),
        why: 'A "!" in front of the hash in /etc/shadow means no password can match. Theo will get a new password once he has set up a key, and the reuse problem is explained to him.',
      },
      {
        id: 'm5-evidence',
        kind: 'choice',
        prompt: 'What should happen to /tmp/.cache/orbit_solutions_v3.csv right now?',
        options: [
          { id: 'delete', label: 'Delete it, it is stolen data.', feedback: 'It is evidence that the attack happened and how. Deleting it destroys proof and breaks the chain of custody.' },
          { id: 'keep', label: 'Leave it in place, record it in notes, and have it collected under chain of custody.' },
          { id: 'chmod', label: 'chmod 777 it so the team can inspect it.', feedback: 'That would expose the data to every account again.' },
          { id: 'move', label: 'Move it into your home directory for safekeeping.', feedback: 'Moving it changes its location and metadata. Leave it as found and document it.' },
        ],
        answer: 'keep',
        why: 'Containment should not destroy evidence. The copy\'s owner (tbrandt) and timestamps (02:33) back up the whole timeline.',
      },
      {
        id: 'm5-root',
        kind: 'choice',
        prompt: 'For the report: what turned a stolen login into a data leak?',
        options: [
          { id: 'perm', label: 'A sensitive file had "other" read/write permissions (666), so any account could read it.' },
          { id: 'tmp', label: '/tmp is writable by everyone.', feedback: '/tmp is supposed to be shared (and has the sticky bit). It was used for staging, but it is not why the data could be read.' },
          { id: 'backup', label: 'The nightly backup copied the data off-site.', feedback: 'The backup is internal and expected.' },
          { id: 'sudo', label: 'Theo had administrator rights.', feedback: 'tbrandt is not in the sudo group.' },
        ],
        answer: 'perm',
        why: 'Password reuse let the attacker in. The 666 mode let them read the data. Fixing either would have stopped this leak, which is why defenders layer protections.',
      },
    ],
    hints: [
      'Read the rule: <code>cat /srv/research/POLICY.txt</code>. Which mode should research data have?',
      'Try <code>chmod 640 /srv/research/lantern/orbit_solutions_v3.csv</code>. It is refused because you do not own the file. Put <code>sudo</code> in front, then check with <code>ls -l /srv/research/lantern</code>.',
      'Lock the account with <code>sudo passwd -l tbrandt</code>, then confirm with <code>sudo passwd -S tbrandt</code> (L = locked).',
    ],
    warnings: ({ vfs }) => {
      const w = [];
      if (!vfs.getNode(PATHS.stagedCopy)) {
        w.push('The staged copy in /tmp/.cache is gone. In a real case, deleting evidence is a serious mistake. Use "Reset case" to restore it if you want to replay.');
      }
      const m = fileMode(vfs, PATHS.exposed);
      if (m !== null && m & 0o002 && m !== 0o666) w.push('The orbit file is world-writable. That is worse than world-readable.');
      return w;
    },
    debrief: [
      'You contained the incident without destroying evidence. Next steps in a real response: reset Theo\'s password after he sets up SSH keys, turn off <code>PasswordAuthentication</code> in <code>/etc/ssh/sshd_config</code>, run the pipeline under an account in the research group instead of opening the file to everyone, notify the partner observatory, and search for other world-readable data with <code>find</code>.',
    ],
  },
];

export const ALL_OBJECTIVES = MISSIONS.flatMap((m) => m.objectives.map((o) => ({ ...o, mission: m.id })));

/** Evaluate a choice or text objective. */
export function checkObjective(obj, value, world) {
  if (obj.kind === 'choice') {
    if (value === obj.answer) return ok;
    const opt = obj.options.find((o) => o.id === value);
    return no(opt?.feedback ?? 'Not quite. Think about what the evidence actually shows.');
  }
  return obj.check(value, world);
}

export const FINAL_TIMELINE = [
  ['Thu 12 Mar 16:18', 'Pipeline fails to write the orbit file; Dr. Okafor runs chmod 666 as a quick fix.'],
  ['Sat 14 Mar 18:05', 'Theo Brandt badges out. He does not return.'],
  ['Sun 15 Mar 01:58', '203.0.113.47 starts guessing usernames (admin, root, test...).'],
  ['02:09 – 02:14', '12 failed passwords for tbrandt, then success at 02:14:37.'],
  ['02:33', 'orbit_solutions_v3.csv (mode 666) is read and copied to /tmp/.cache.'],
  ['02:36', '46 MB uploaded to 198.51.100.23 over HTTPS in 46 seconds.'],
  ['02:38 – 02:41', 'The archive is deleted; the session ends.'],
  ['08:12', 'Dr. Okafor reports the leak.'],
  ['Your fix', 'File set to 640, tbrandt locked, evidence preserved.'],
];
