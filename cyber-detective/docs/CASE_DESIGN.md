# Case design: IR-0315 "The Missing Files"

> **Spoilers.** This is the complete evidence chain and solution, for teachers,
> testers and maintainers. Everything here is fictional. IP addresses come from
> the reserved documentation ranges (RFC 5737: 192.0.2.0/24, 198.51.100.0/24,
> 203.0.113.0/24) and private space (10.20.0.0/16).

## Setting

**Halcyon Ridge Observatory**, a small fictional research observatory. Its
research archive server is **`archive01`**. Project **LANTERN** (lead: Dr. Imani
Okafor) has produced unreleased orbit solutions for newly found near-Earth objects.

On Sunday 15 March 2026, rows from that unreleased data appear in an anonymous
forum post. The player is an incident investigator who logs into `archive01` at
09:28 with a forensic account (`investigator`).

## People and accounts

| Person | Account | UID | Groups | Role |
|---|---|---|---|---|
| (player) | `investigator` | 1001 | investigator, adm, sudo, forensics | Incident investigator |
| Dr. Imani Okafor | `iokafor` | 1002 | iokafor, research | LANTERN principal investigator, owns the data |
| Theo Brandt | `tbrandt` | 1003 | tbrandt, observers | Day-shift telescope operator. **His account is compromised.** He is not the thief. |
| Priya Ramaswamy | `pramaswamy` | 1004 | pramaswamy, adm, sudo, forensics | Systems lead, collected the evidence |
| Leo Nakamura | `lnakamura` | 1005 | lnakamura, research, observers | Postdoc (normal activity) |
| — | `svc_weather` | 998 | svc_weather | Weather-station telemetry service |
| — | `svc_pipeline` | 997 | svc_pipeline | LANTERN reduction pipeline (why the file was opened up) |
| — | `backup` | 34 | backup | Nightly backup job |

Network: observatory addresses are `10.20.0.0/16`; VPN clients get `10.20.9.x`.
Theo's control-room workstation is `10.20.3.22`.

- **Attacker source:** `203.0.113.47` (external)
- **Exfiltration destination:** `198.51.100.23:443` (external)
- **Red herrings:** `192.0.2.88` (a scanner that fails twice and leaves);
  `10.20.0.12:873` (the large but expected nightly internal backup).

## Master timeline

| When | Event | Where the player sees it |
|---|---|---|
| Thu 12 Mar 16:18:02 | Pipeline (running as `svc_pipeline`, not in `research`) fails: Permission denied | `lantern/pipeline/run.log` |
| Thu 12 Mar ~16:18–16:19 | Dr. Okafor runs `chmod 666` to unblock it and forgets to revert | `statement_iokafor.txt`; gap in `run.log` |
| Thu 12 Mar 16:20:05 | Pipeline rewrites `orbit_solutions_v3.csv` (sets Modify and Change) | `stat`; `run.log` |
| Sat 14 Mar 07:58 / 18:05 | Theo badges in and out | `badge_export.csv` |
| Sat 14 Mar 09:15, 16:58 | Theo's normal logins from `10.20.3.22` | `auth.log` |
| Sun 15 Mar 01:58–02:06 | `203.0.113.47` guesses common usernames (8 failures) | `auth.log` |
| 02:09:03–02:14:20 | 12 failed passwords for `tbrandt` from `203.0.113.47` | `auth.log` |
| **02:14:37** | **Accepted password for `tbrandt` from `203.0.113.47`** | `auth.log` |
| 02:33:51 | Orbit file read and copied to `/tmp/.cache/` | `stat` Access time; copy's mtime; bash history |
| **02:36:58** | **46-second upload of 48,213,504 bytes to `198.51.100.23:443`** | `egress.log` |
| 02:38:02 | Staged archive `sky.tgz` deleted | bash history; `/tmp/.cache` mtime |
| **02:41:09** | **Attacker session closes** | `auth.log` |
| 04:12 | `192.0.2.88` fails twice as root (unrelated noise) | `auth.log` |
| 07:40 | Partner observatory emails a link to the forum post | briefing |
| 08:12 | Dr. Okafor reports the incident | briefing |
| 08:44 | Priya copies Theo's bash history into the evidence folder | `auth.log` (sudo line), chain of custody |
| 09:15 | Priya captures a permission snapshot | `/cases/IR-0315/snapshot/` |
| 09:28 | Investigator logs in (the player) | `auth.log` |

## Why the attack worked (the lesson)

1. Theo reused a variant of a password from a breached stargazing forum, and
   `sshd` allows password logins (`PasswordAuthentication yes`).
2. Logging in as Theo should **not** have exposed LANTERN data. Theo is not in
   the `research` group, and properly protected files (`discovery_draft.tex`,
   mode `640`) refused him. His bash history shows that denied attempt.
3. `orbit_solutions_v3.csv` was mode **`666` (`rw-rw-rw-`)**. The **other**
   permission bits let *every* account on the system read (and write) it.
4. The attacker copied it to a hidden directory, compressed it and uploaded it.

**A successful login only proves the credentials were used.** Theo was off-site
according to the badge records and has no VPN, and the login came from an
external address. He is a victim of credential reuse, not the proven thief.

## Missions and solutions

### Mission 1: Find the case briefing
Start: `/home/investigator`, which contains `welcome.txt` and `inbox/from_priya.txt`.
Path: `cat welcome.txt`, then `cd inbox`, then `cat from_priya.txt`, then `cat /cases/IR-0315/briefing.txt`.

| Question | Answer |
|---|---|
| Affected system | `archive01` |
| Time the incident was reported | `08:12` |
| First evidence location | `/var/log/auth.log` |

### Mission 2: Investigate the logins
Useful commands: `grep "Failed password" /var/log/auth.log | grep tbrandt`,
`grep Accepted /var/log/auth.log`, `grep 203.0.113.47 /var/log/auth.log | tail -n 3`.

| Question | Answer |
|---|---|
| Compromised account | `tbrandt` |
| Attacker source address | `203.0.113.47` |
| Successful login time | `02:14` |
| Session end time | `02:41` |

### Mission 3: Find the exposed research file
Useful commands: `find /srv -perm 666 2>/dev/null`, `ls -l /srv/research/lantern`,
`stat /srv/research/lantern/orbit_solutions_v3.csv`, `id tbrandt`.

| Question | Answer |
|---|---|
| Full path of the exposed file | `/srv/research/lantern/orbit_solutions_v3.csv` |
| Numeric mode | `666` |
| Which permission class let `tbrandt` read it | **other** |
| Last access time | `02:33` |

### Mission 4: Trace the transfer
Useful commands: `cat /cases/IR-0315/evidence/tbrandt.bash_history`, `ls -a /tmp`,
`ls -la /tmp/.cache`, `cut -d' ' -f4 /var/log/egress.log | sort | uniq -c`,
`grep tbrandt /var/log/egress.log`, `cat` of the statements and badge export.

| Question | Answer |
|---|---|
| Hidden staging directory | `/tmp/.cache` |
| Destination address | `198.51.100.23` |
| Upload start time | `02:36` (`02:37` is accepted as rounding) |
| Best-supported conclusion | Theo's credentials were used from outside while he was off-site. Treat him as a likely victim, not a proven thief. |

### Mission 5: Close the exposure
These objectives are checked against the live virtual filesystem.

| Objective | Solution |
|---|---|
| Set the orbit file to `640` | `sudo chmod 640 /srv/research/lantern/orbit_solutions_v3.csv` (without `sudo` you get "Operation not permitted", because only the owner or root may chmod) |
| Lock the compromised account | `sudo passwd -l tbrandt` (puts `!` in front of the hash in `/etc/shadow`; verify with `sudo passwd -S tbrandt`) |
| What to do with `/tmp/.cache/orbit_solutions_v3.csv` | Preserve it as evidence, document it, and leave it in place |
| Root cause | A sensitive file had `other` read/write permission (666), so any compromised login could read it |

The snapshot in `/cases/IR-0315/snapshot/` keeps the original `666` listing so the
exposure stays understandable after the fix.
