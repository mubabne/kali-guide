// Command reference shared by `help`, `man`, and the Field Guide panel.
// `mission` is the mission that introduces the command (0 = general utility).

export const DOCS = {
  help: {
    mission: 1,
    usage: 'help [command]',
    summary: 'List the commands this simulation supports, or explain one.',
    examples: [
      ['help', 'show every supported command'],
      ['help grep', 'explain grep and show examples'],
    ],
  },
  pwd: {
    mission: 1,
    usage: 'pwd',
    summary: 'Print working directory: the absolute path of the folder you are in.',
    examples: [['pwd', 'e.g. /home/investigator']],
  },
  ls: {
    mission: 1,
    usage: 'ls [-l] [-a] [-h] [path...]',
    summary: 'List what is inside a directory.',
    examples: [
      ['ls', 'list the current directory'],
      ['ls /var/log', 'list another directory by absolute path'],
      ['ls -l', 'long format: permissions, owner, group, size, date'],
      ['ls -a', 'include hidden entries (names starting with a dot)'],
    ],
    notes: 'Options combine: ls -la is the same as ls -l -a.',
  },
  cd: {
    mission: 1,
    usage: 'cd [directory]',
    summary: 'Change directory. With no argument, go home.',
    examples: [
      ['cd inbox', 'relative: a folder inside where you are'],
      ['cd /cases/IR-0315', 'absolute: starts at the root /'],
      ['cd ..', 'up one level (the parent directory)'],
      ['cd ~', 'back to your home directory'],
      ['cd -', 'back to the previous directory'],
    ],
  },
  cat: {
    mission: 1,
    usage: 'cat [-n] file...',
    summary: 'Print the contents of files (or of piped input).',
    examples: [
      ['cat welcome.txt', 'print a file'],
      ['cat -n notes.txt', 'print with line numbers'],
    ],
  },
  grep: {
    mission: 2,
    usage: 'grep [-i] [-v] [-c] [-n] [-r] [-w] [-F] PATTERN [file...]',
    summary: 'Print only the lines that match a pattern (a regular expression).',
    examples: [
      ['grep Failed /var/log/auth.log', 'lines containing "Failed"'],
      ['grep -i "accepted" /var/log/auth.log', 'ignore upper/lower case'],
      ['grep -c tbrandt /var/log/auth.log', 'count matching lines instead of printing them'],
      ['grep -v CRON /var/log/auth.log', 'invert: lines that do NOT match'],
      ['grep -n Failed file', 'show line numbers'],
    ],
    notes: 'Quote patterns that contain spaces: grep "Failed password" file. In a pattern, "." means any character, so "1.2" also matches "1x2".',
  },
  head: {
    mission: 2,
    usage: 'head [-n N] [file...]',
    summary: 'Show the first lines of a file (10 by default).',
    examples: [
      ['head /var/log/auth.log', 'first 10 lines'],
      ['head -n 3 file', 'first 3 lines'],
    ],
  },
  tail: {
    mission: 2,
    usage: 'tail [-n N] [file...]',
    summary: 'Show the last lines of a file (10 by default). Logs grow at the bottom, so tail shows the newest entries.',
    examples: [
      ['tail /var/log/auth.log', 'last 10 lines'],
      ['tail -n 5 file', 'last 5 lines'],
      ['tail -n +20 file', 'everything from line 20 on'],
    ],
  },
  '|': {
    mission: 2,
    usage: 'command1 | command2',
    summary: 'The pipe sends the output of one command into the next command as its input.',
    examples: [
      ['grep Failed /var/log/auth.log | head -n 5', 'first 5 failed lines'],
      ['grep "Failed password" /var/log/auth.log | grep tbrandt', 'filter twice'],
      ['grep tbrandt /var/log/auth.log | wc -l', 'count the matches'],
    ],
  },
  wc: {
    mission: 2,
    usage: 'wc [-l] [-w] [-c] [file...]',
    summary: 'Count lines, words and bytes. wc -l is the classic way to count matches.',
    examples: [['grep Failed /var/log/auth.log | wc -l', 'how many failed lines?']],
  },
  find: {
    mission: 3,
    usage: 'find [path...] [-name PATTERN] [-type f|d] [-perm MODE] [-user NAME] [-group NAME] [-maxdepth N]',
    summary: 'Walk a directory tree and print paths that match every test you give.',
    examples: [
      ['find /srv -name "*.csv"', 'files whose name ends in .csv'],
      ['find /srv -type d', 'only directories'],
      ['find /srv -perm 666', 'mode exactly 666 (rw-rw-rw-)'],
      ['find /srv -perm -o+r', 'readable by "other" (at least these bits)'],
      ['find /srv -user iokafor', 'owned by a user'],
      ['find / -name "*lantern*" 2>/dev/null', 'hide "Permission denied" noise'],
    ],
    notes: 'Quote name patterns so the shell does not expand them first. 2>/dev/null throws away error messages (stream 2).',
  },
  stat: {
    mission: 3,
    usage: 'stat [-c FORMAT] file...',
    summary: 'Show a file\'s full metadata: size, owner, group, numeric permissions and three timestamps.',
    examples: [
      ['stat file', 'Access = last read, Modify = content changed, Change = metadata (like permissions) changed'],
      ['stat -c "%a %U %G %n" file', 'custom format: octal mode, user, group, name'],
    ],
  },
  id: {
    mission: 3,
    usage: 'id [user]',
    summary: 'Show a user\'s numeric ID and the groups they belong to.',
    examples: [
      ['id', 'your own identity'],
      ['id tbrandt', 'which groups does tbrandt belong to?'],
    ],
  },
  groups: {
    mission: 3,
    usage: 'groups [user]',
    summary: 'List the groups a user belongs to.',
    examples: [['groups iokafor', 'groups for Dr. Okafor']],
  },
  sort: {
    mission: 4,
    usage: 'sort [-r] [-n] [-u] [-k N] [-t SEP] [file...]',
    summary: 'Sort lines alphabetically (or numerically with -n).',
    examples: [
      ['sort names.txt', 'A to Z'],
      ['sort -rn counts.txt', 'biggest number first'],
      ['sort -t= -k2 file', 'sort by the 2nd field, using = as separator'],
    ],
  },
  uniq: {
    mission: 4,
    usage: 'uniq [-c] [-d] [-u] [file...]',
    summary: 'Collapse repeated adjacent lines. Sort first so duplicates sit together. -c prefixes each line with its count.',
    examples: [['cut -d" " -f4 /var/log/egress.log | sort | uniq -c', 'count connections per destination']],
  },
  cut: {
    mission: 4,
    usage: 'cut -d SEP -f LIST [file...]   |   cut -c LIST [file...]',
    summary: 'Keep selected fields (columns) from each line.',
    examples: [
      ['cut -d" " -f4 /var/log/egress.log', 'the 4th space-separated field'],
      ['cut -d, -f3,5 file.csv', 'fields 3 and 5 of a CSV'],
      ['cut -d: -f1 /etc/passwd', 'every account name'],
    ],
  },
  chmod: {
    mission: 5,
    usage: 'chmod MODE file...',
    summary: 'Change permissions. Only the file\'s owner or root may do this.',
    examples: [
      ['chmod 640 file', 'numeric: owner rw-, group r--, other ---'],
      ['chmod o-rw file', 'symbolic: remove read and write from "other"'],
      ['chmod g+r,o= file', 'add group read, clear all "other" bits'],
    ],
    notes: 'Each digit is a sum: read = 4, write = 2, execute = 1. 6 = rw-, 4 = r--, 0 = ---.',
  },
  sudo: {
    mission: 5,
    usage: 'sudo command [args...]',
    summary: 'Run one command as root (the administrator). Use it only when you need it.',
    examples: [
      ['sudo cat /etc/shadow', 'read a root-only file'],
      ['sudo chmod 640 file', 'change permissions on a file you do not own'],
    ],
    notes: 'Simulation note: no password is requested. Redirections like > are still done by your own user, just like real bash.',
  },
  passwd: {
    mission: 5,
    usage: 'passwd -l user | -u user | -S user',
    summary: 'Manage account passwords. -l locks an account, -u unlocks it, -S shows its status (L = locked, P = usable password).',
    examples: [
      ['sudo passwd -S tbrandt', 'show the status'],
      ['sudo passwd -l tbrandt', 'lock password login for the account'],
    ],
  },
  whoami: { mission: 0, usage: 'whoami', summary: 'Print the user you are running as.', examples: [['whoami', '']] },
  hostname: { mission: 0, usage: 'hostname', summary: 'Print the name of this machine.', examples: [['hostname', '']] },
  date: { mission: 0, usage: 'date', summary: 'Print the current (simulated) date and time.', examples: [['date', '']] },
  uname: { mission: 0, usage: 'uname [-a]', summary: 'Print system information.', examples: [['uname -a', '']] },
  echo: {
    mission: 0,
    usage: 'echo [text...]',
    summary: 'Print text. Combine with > or >> to write files.',
    examples: [
      ['echo hello', 'print hello'],
      ['echo "attacker: 203.0.113.47" >> ~/findings.txt', 'append a line to a file'],
    ],
    notes: '> overwrites a file, >> appends to it.',
  },
  touch: { mission: 0, usage: 'touch file...', summary: 'Create an empty file, or update a file\'s timestamp.', examples: [['touch ~/todo.txt', '']] },
  mkdir: { mission: 0, usage: 'mkdir [-p] dir...', summary: 'Create directories (-p creates parents too).', examples: [['mkdir ~/scratch', '']] },
  cp: { mission: 0, usage: 'cp source dest', summary: 'Copy a file.', examples: [['cp /cases/IR-0315/briefing.txt ~/', 'copy into your home']] },
  mv: { mission: 0, usage: 'mv source dest', summary: 'Move or rename a file.', examples: [['mv notes.txt old-notes.txt', '']] },
  rm: {
    mission: 0,
    usage: 'rm [-r] [-f] path...',
    summary: 'Remove files (-r for directories). There is no undo, so never use it on evidence.',
    examples: [['rm ~/scratch.txt', '']],
  },
  history: { mission: 0, usage: 'history [N]', summary: 'Show commands you have typed. Up/Down arrows recall them.', examples: [['history 5', '']] },
  clear: { mission: 0, usage: 'clear', summary: 'Clear the screen (Ctrl+L also works).', examples: [['clear', '']] },
  hint: { mission: 0, usage: 'hint', summary: 'Reveal the next hint for the current mission.', examples: [['hint', '']] },
  man: { mission: 0, usage: 'man command', summary: 'Same as help command in this simulation.', examples: [['man ls', '']] },
  usermod: {
    mission: 0,
    usage: 'usermod -L user | -U user',
    summary: 'Lock (-L) or unlock (-U) an account\'s password. Same effect as passwd -l / -u.',
    examples: [['sudo usermod -L tbrandt', '']],
  },
};

export const GUIDE_SECTIONS = [
  { mission: 1, title: 'Getting around', names: ['help', 'pwd', 'ls', 'cd', 'cat'] },
  { mission: 2, title: 'Searching logs', names: ['grep', 'head', 'tail', '|', 'wc'] },
  { mission: 3, title: 'Files and permissions', names: ['find', 'stat', 'id', 'groups'] },
  { mission: 4, title: 'Summarising data', names: ['cut', 'sort', 'uniq'] },
  { mission: 5, title: 'Fixing things', names: ['chmod', 'sudo', 'passwd'] },
  {
    mission: 0,
    title: 'Utilities',
    names: ['echo', 'whoami', 'hostname', 'date', 'uname', 'touch', 'mkdir', 'cp', 'mv', 'rm', 'usermod', 'history', 'clear', 'hint', 'man'],
  },
];
