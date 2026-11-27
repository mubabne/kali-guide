import { h } from './dom.js';
import { FINAL_TIMELINE, MISSIONS } from '../game/missions.js';
import { GUIDE_SECTIONS } from '../terminal/docs.js';

const modal = () => document.getElementById('modal');

export function openModal(content, { onClose, labelledBy } = {}) {
  const dlg = modal();
  dlg.replaceChildren(content);
  if (labelledBy) dlg.setAttribute('aria-labelledby', labelledBy);
  dlg.onclose = () => onClose?.();
  if (!dlg.open) dlg.showModal();
  dlg.querySelector('[autofocus]')?.focus({ preventScroll: true });
  dlg.scrollTop = 0;
}

export function closeModal() {
  const dlg = modal();
  if (dlg.open) dlg.close();
}

const closeBtn = (label = 'Close') => h('button', { class: 'btn btn-primary', type: 'button', autofocus: true, onclick: closeModal }, label);

export function onboarding(onStart) {
  openModal(
    h(
      'div',
      { class: 'modal-body onboarding' },
      h('div', { class: 'modal-kicker' }, 'Case IR-0315 · Halcyon Ridge Observatory'),
      h('h2', { id: 'm-title' }, 'Cyber Detective: The Missing Files'),
      h(
        'p',
        { class: 'lead' },
        'Unreleased research data has leaked from an observatory\'s archive server. You are the investigator. Use Linux commands to find out how it happened, where the data went, and how to close the hole.',
      ),
      h(
        'ul',
        { class: 'onboard-list' },
        h('li', {}, h('b', {}, 'Left: a terminal. '), 'Type commands and press Enter. Start with ', h('code', {}, 'ls'), ' and ', h('code', {}, 'cat welcome.txt'), '.'),
        h('li', {}, h('b', {}, 'Right: your case file. '), 'Five missions, each with questions to answer from the evidence. Hints are there when you need them.'),
        h('li', {}, h('b', {}, 'No experience needed. '), 'The Field Guide explains every command with examples you can click.'),
      ),
      h(
        'div',
        { class: 'sim-callout' },
        h('b', {}, 'This is a simulation. '),
        'The terminal runs entirely in your browser on a fictional, built-in filesystem with a documented subset of Linux commands. It is not Kali Linux, not a real shell, and it never touches your computer or any network. All people, data and addresses are made up.',
      ),
      h('p', { class: 'muted small' }, 'Progress, notes and history are saved in this browser only. About 20 to 30 minutes.'),
      h(
        'div',
        { class: 'modal-actions' },
        h('button', { class: 'btn btn-primary btn-wide', type: 'button', autofocus: true, onclick: closeModal }, 'Start investigating'),
      ),
    ),
    { onClose: onStart, labelledBy: 'm-title' },
  );
}

export function helpModal() {
  const commands = GUIDE_SECTIONS.flatMap((s) => s.names).filter((n) => n !== '|');
  openModal(
    h(
      'div',
      { class: 'modal-body' },
      h('h2', { id: 'm-title' }, 'Help'),
      h(
        'div',
        { class: 'sim-callout' },
        h('b', {}, 'Simulated terminal. '),
        'This game runs a browser-based terminal simulation with a virtual filesystem. It does not run Kali Linux or a real operating-system shell. Commands work on fictional data and support a documented subset of real options. Network tools, package managers, editors and real exploitation are not included.',
      ),
      h('h3', {}, 'How to play'),
      h(
        'ol',
        {},
        h('li', {}, 'Read the mission in the Case file tab.'),
        h('li', {}, 'Explore the evidence with terminal commands.'),
        h('li', {}, 'Type answers into the objectives and press Check. Wrong answers give feedback and cost nothing.'),
        h('li', {}, 'Mission 5 objectives check the real state of the virtual system, so make the change and verify it.'),
      ),
      h('h3', {}, 'Supported commands'),
      h('p', { class: 'cmd-cloud' }, commands.map((c) => h('code', {}, c))),
      h('p', { class: 'muted small' }, 'Plus pipes |, redirects > >> 2> < 2>&1, command lists ; && ||, quotes, * ? globs, ~, $HOME, $USER. Type help <command> in the terminal for details.'),
      h('h3', {}, 'Keyboard'),
      h(
        'ul',
        { class: 'keys' },
        h('li', {}, h('kbd', {}, 'Enter'), ' run the command'),
        h('li', {}, h('kbd', {}, 'Tab'), ' complete a command or path'),
        h('li', {}, h('kbd', {}, '↑'), ' ', h('kbd', {}, '↓'), ' previous / next command'),
        h('li', {}, h('kbd', {}, 'Ctrl'), '+', h('kbd', {}, 'L'), ' clear screen, ', h('kbd', {}, 'Ctrl'), '+', h('kbd', {}, 'C'), ' cancel the line'),
      ),
      h('h3', {}, 'Saving'),
      h(
        'p',
        {},
        'Progress, notes, command history, your current directory and changes to the virtual files are saved in this browser (localStorage). Nothing is sent anywhere. Use "Reset case" to start over.',
      ),
      h('div', { class: 'modal-actions' }, closeBtn()),
    ),
    { labelledBy: 'm-title' },
  );
}

export function confirmReset(onConfirm) {
  openModal(
    h(
      'div',
      { class: 'modal-body narrow' },
      h('h2', { id: 'm-title' }, 'Reset the case?'),
      h('p', {}, 'This erases your progress, answers, notes, command history and every change you made to the virtual files, then starts the case from the beginning.'),
      h(
        'div',
        { class: 'modal-actions' },
        h('button', { class: 'btn btn-ghost', type: 'button', autofocus: true, onclick: closeModal }, 'Cancel'),
        h(
          'button',
          {
            class: 'btn btn-danger-solid',
            type: 'button',
            onclick: () => {
              closeModal();
              onConfirm();
            },
          },
          'Reset everything',
        ),
      ),
    ),
    { labelledBy: 'm-title' },
  );
}

export function caseClosed(stats, onReplay) {
  const mins = Math.max(1, Math.round(stats.ms / 60000));
  openModal(
    h(
      'div',
      { class: 'modal-body closed' },
      h('div', { class: 'stamp', 'aria-hidden': 'true' }, 'CASE CLOSED'),
      h('h2', { id: 'm-title' }, 'IR-0315 is solved'),
      h(
        'p',
        { class: 'lead' },
        'A reused password let an outsider log in as Theo Brandt. A research file left at mode 666 let that login read embargoed data, and 46 MB went to 198.51.100.23. You found it, fixed it, and kept the evidence intact.',
      ),
      h(
        'ol',
        { class: 'timeline' },
        FINAL_TIMELINE.map(([t, e]) => h('li', {}, h('span', { class: 'tl-time' }, t), h('span', { class: 'tl-event' }, e))),
      ),
      h(
        'div',
        { class: 'stats' },
        stat('Missions', `${MISSIONS.length}/${MISSIONS.length}`),
        stat('Hints used', String(stats.hints)),
        stat('Wrong guesses', String(stats.wrong)),
        stat('Time', `${mins} min`),
      ),
      h('h3', {}, 'What you practised'),
      h(
        'p',
        { class: 'cmd-cloud' },
        ['pwd', 'ls', 'cd', 'cat', 'grep', 'head', 'tail', '|', 'wc', 'find', 'ls -l', 'stat', 'id', 'ls -a', 'cut', 'sort', 'uniq -c', 'chmod', 'sudo', 'passwd -l'].map((c) =>
          h('code', {}, c),
        ),
      ),
      h('h3', {}, 'Keep going'),
      h(
        'p',
        {},
        'Ready for a real shell? Wargames like ',
        h('a', { href: 'https://overthewire.org/wargames/bandit/', target: '_blank', rel: 'noopener noreferrer' }, 'OverTheWire Bandit'),
        ' and ',
        h('a', { href: 'https://picoctf.org/', target: '_blank', rel: 'noopener noreferrer' }, 'picoCTF'),
        ' use the same skills on real Linux systems. Learn what Kali is for at ',
        h('a', { href: 'https://www.kali.org/docs/introduction/what-is-kali-linux/', target: '_blank', rel: 'noopener noreferrer' }, 'kali.org'),
        '. (This game is not affiliated with any of them.)',
      ),
      h(
        'div',
        { class: 'modal-actions' },
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { closeModal(); onReplay(); } }, 'Play again from the start'),
        closeBtn('Keep exploring'),
      ),
    ),
    { labelledBy: 'm-title' },
  );
}

function stat(label, value) {
  return h('div', { class: 'stat' }, h('div', { class: 'stat-value' }, value), h('div', { class: 'stat-label' }, label));
}
