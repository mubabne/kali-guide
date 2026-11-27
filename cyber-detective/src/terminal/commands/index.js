import { pwd, cd, ls } from './nav.js';
import { cat, head, tail, echo, touch, mkdir, rm, cp, mv } from './files.js';
import { grep, wc, sort, uniq, cut } from './text.js';
import { find } from './find.js';
import { stat, chmod, id, groupsCmd, whoami, passwd, usermod } from './perms.js';
import { help, man, clear, history, date, hostname, uname, hint, exit } from './misc.js';

// Every supported command is a reusable handler operating on the virtual filesystem.
export const COMMANDS = {
  help,
  man,
  pwd,
  cd,
  ls,
  cat,
  head,
  tail,
  grep,
  wc,
  sort,
  uniq,
  cut,
  find,
  stat,
  id,
  groups: groupsCmd,
  whoami,
  chmod,
  passwd,
  usermod,
  echo,
  touch,
  mkdir,
  rm,
  cp,
  mv,
  history,
  clear,
  date,
  hostname,
  uname,
  hint,
  exit,
  logout: exit,
};

export const ALIASES = {
  ll: ['ls', '-la'],
  la: ['ls', '-a'],
  dir: ['ls'],
};

const NETWORK = 'real network tools are not part of this browser simulation (planned for a future real-Linux lab).';
const EDITOR = 'text editors are not simulated. Read files with cat, head or tail; write with echo "text" > file.';
const ATTACKER =
  'not available in this simulation. You do not need it: the evidence of what the attacker did with it is already on disk.';

export const NOT_SIMULATED = {
  nano: EDITOR,
  vim: EDITOR,
  vi: EDITOR,
  emacs: EDITOR,
  less: 'not simulated. Use cat, or head / tail for long files (e.g. cat file | head -n 40).',
  more: 'not simulated. Use cat, or head / tail for long files.',
  su: 'interactive root shells are disabled here. Prefix a single command with sudo instead.',
  ssh: NETWORK,
  scp: NETWORK,
  ping: NETWORK,
  nmap: NETWORK,
  netstat: NETWORK,
  ss: NETWORK,
  ip: NETWORK,
  ifconfig: NETWORK,
  wget: NETWORK,
  nc: NETWORK,
  curl: ATTACKER,
  tar: ATTACKER,
  gzip: ATTACKER,
  chown: 'not simulated. Ownership is part of the evidence, so this case only needs chmod.',
  apt: 'package management is not simulated.',
  'apt-get': 'package management is not simulated.',
  python: 'programming languages are not part of this simulation.',
  python3: 'programming languages are not part of this simulation.',
  ps: 'process tools are not simulated. Evidence for this case is in files and logs.',
  top: 'process tools are not simulated. Evidence for this case is in files and logs.',
  kill: 'process tools are not simulated.',
  tree: 'not simulated. Try: find . -type d  (lists every folder below this one).',
  file: 'not simulated. Most evidence here is plain text; try cat or head.',
  sha256sum: 'hashing is not simulated in version one.',
};
