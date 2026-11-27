import './styles.css';
import { Shell } from './terminal/shell.js';
import { COMMANDS, ALIASES } from './terminal/commands/index.js';
import { loadState, saveState, clearState, freshState, makeVfs } from './game/state.js';
import { MISSIONS, checkObjective } from './game/missions.js';
import { TerminalView } from './ui/terminalView.js';
import { renderCase } from './ui/casePanel.js';
import { renderGuide } from './ui/guidePanel.js';
import { h } from './ui/dom.js';
import { onboarding, helpModal, confirmReset, caseClosed } from './ui/modals.js';

const $ = (id) => document.getElementById(id);

let state;
let vfs;
let shell;
let term;
let saveTimer = null;
let storageWarned = false;

// ------------------------------------------------------------------ game controller

const game = {
  drafts: {},
  feedback: {},
  commandNames: new Set([...Object.keys(COMMANDS), ...Object.keys(ALIASES), 'sudo']),

  get state() {
    return state;
  },
  get vfs() {
    return vfs;
  },
  get mission() {
    return MISSIONS[state.mission];
  },

  paste(text) {
    term.paste(text);
    if (window.matchMedia('(max-width: 900px)').matches) {
      document.querySelector('.terminal').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  },

  showGuide(name) {
    selectTab('guide');
    const el = document.getElementById(`guide-${name === '|' ? 'pipe' : name.split(' ')[0]}`);
    if (el) {
      el.open = true;
      el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      el.querySelector('summary')?.focus({ preventScroll: true });
    }
  },

  isSolved(id) {
    return !!state.solved[id];
  },

  missionComplete(m = game.mission) {
    return m.objectives.every((o) => state.solved[o.id]);
  },

  taskStatus(o) {
    if (state.solved[o.id] && game.missionComplete()) return { ok: true };
    return o.check(null, { vfs });
  },

  setFeedback(id, msg) {
    game.feedback[id] = msg;
    renderAll();
  },

  submit(id, raw) {
    const obj = game.mission.objectives.find((o) => o.id === id);
    if (!obj) return;
    const value = String(raw ?? '').trim();
    if (!value) return game.setFeedback(id, 'Type an answer first.');
    const result = checkObjective(obj, value, { vfs });
    if (result.ok) {
      state.solved[id] = true;
      state.answers[id] = value;
      delete game.feedback[id];
      toast('Correct. See "Why it matters".', 'ok');
      afterProgress();
    } else {
      state.attempts[id] = (state.attempts[id] ?? 0) + 1;
      game.feedback[id] = result.msg;
    }
    persist();
    renderAll();
  },

  /** Reveal the next hint. Returns plain text for the terminal `hint` command. */
  revealHint() {
    const m = game.mission;
    if (game.missionComplete(m)) return 'This mission is complete. Read the debrief in the Case file.';
    const used = state.hints[m.id] ?? 0;
    if (used >= m.hints.length) return stripTags(m.hints[m.hints.length - 1]) + '  (that was the last hint)';
    state.hints[m.id] = used + 1;
    persist();
    renderAll();
    return stripTags(m.hints[used]);
  },

  advance() {
    if (state.mission === MISSIONS.length - 1) {
      if (!state.completedAt) state.completedAt = Date.now();
      persist();
      showCaseClosed();
      return;
    }
    state.debriefed[game.mission.id] = true;
    state.mission++;
    persist();
    renderAll();
    $('panel-case').scrollTop = 0;
    announceMission();
    term.focus();
  },
};

function stripTags(html) {
  const d = document.createElement('div');
  d.innerHTML = html;
  return d.textContent;
}

// ------------------------------------------------------------------ progress and live checks

function afterProgress() {
  const m = game.mission;
  if (game.missionComplete(m)) {
    term.system(`\n★ Mission ${m.number} complete: ${m.title}. Read the debrief in the Case file.\n`, 'ok');
    toast(`Mission ${m.number} complete!`, 'ok');
  }
}

/** Re-check objectives that depend on the live filesystem (Mission 5 tasks). */
function evaluateTasks() {
  const m = game.mission;
  if (game.missionComplete(m)) return false;
  let changed = false;
  for (const o of m.objectives) {
    if (o.kind !== 'task') continue;
    const ok = o.check(null, { vfs }).ok;
    if (ok !== !!state.solved[o.id]) {
      changed = true;
      if (ok) {
        state.solved[o.id] = true;
        state.answers[o.id] = 'done';
        term.system(`✓ Objective complete: ${o.prompt}`, 'ok');
        afterProgress();
      } else {
        delete state.solved[o.id];
        term.system(`✗ Objective no longer met: ${o.prompt}`, 'err');
      }
    }
  }
  return changed;
}

function warningsKey() {
  return JSON.stringify(game.mission.warnings?.({ vfs }) ?? []);
}

function announceMission() {
  const m = game.mission;
  term.system(`\n── Mission ${m.number} of ${MISSIONS.length}: ${m.title} ──  (objectives are in the Case file)\n`, 'hl');
}

// ------------------------------------------------------------------ rendering

function renderProgress() {
  const list = $('progress');
  list.replaceChildren(
    ...MISSIONS.map((m, i) => {
      const complete = i < state.mission || (i === state.mission && game.missionComplete(m));
      const current = i === state.mission;
      const status = complete ? 'complete' : current ? 'current' : 'locked';
      return h(
        'li',
        { class: `pip is-${status}`, title: `Mission ${m.number}: ${m.title} (${status})`, 'aria-current': current ? 'step' : null },
        h('span', { class: 'pip-num' }, complete ? '✓' : String(m.number)),
        h('span', { class: 'pip-label' }, m.title),
        h('span', { class: 'sr-only' }, ` (${status})`),
      );
    }),
  );
}

function renderNotes() {
  const panel = $('panel-notes');
  if (panel.querySelector('textarea')) {
    panel.querySelector('textarea').value = state.notes;
    return;
  }
  const area = h('textarea', {
    class: 'notes-area',
    'aria-label': 'Investigation notes',
    placeholder:
      'Write down what you find as you go: times, accounts, addresses, file paths, and why they matter.\n\nExample:\n02:14  tbrandt login from 203.0.113.47 (outside!)',
    spellcheck: 'true',
  });
  area.value = state.notes;
  area.addEventListener('input', () => {
    state.notes = area.value;
    persist();
  });
  panel.replaceChildren(
    h(
      'div',
      { class: 'notes' },
      h('h2', {}, 'Investigator notes'),
      h('p', { class: 'muted small' }, 'Saved automatically in this browser. You can also write files in the terminal, e.g. echo "lead: 203.0.113.47" >> ~/findings.txt'),
      area,
    ),
  );
}

function renderAll() {
  renderProgress();
  renderCase($('panel-case'), game);
  renderGuide($('panel-guide'), game);
}

// ------------------------------------------------------------------ tabs, toasts

function selectTab(name) {
  for (const t of ['case', 'guide', 'notes']) {
    const on = t === name;
    $(`tab-${t}`).setAttribute('aria-selected', String(on));
    $(`tab-${t}`).tabIndex = on ? 0 : -1;
    $(`panel-${t}`).hidden = !on;
  }
}

function setupTabs() {
  const names = ['case', 'guide', 'notes'];
  names.forEach((n, i) => {
    const tab = $(`tab-${n}`);
    tab.addEventListener('click', () => selectTab(n));
    tab.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const next = names[(i + (e.key === 'ArrowRight' ? 1 : names.length - 1)) % names.length];
      selectTab(next);
      $(`tab-${next}`).focus();
    });
  });
  selectTab('case');
}

function toast(text, kind = 'info') {
  const el = h('div', { class: `toast toast-${kind}` }, text);
  $('toasts').append(el);
  setTimeout(() => el.classList.add('out'), 2600);
  setTimeout(() => el.remove(), 3100);
}

// ------------------------------------------------------------------ persistence

function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 250);
}

function saveNow() {
  clearTimeout(saveTimer);
  if (vfs.dirty) state.fs = vfs.root;
  const ok = saveState(state);
  if (!ok && !storageWarned) {
    storageWarned = true;
    toast('Your browser is blocking storage, so progress will not be saved.', 'warn');
  }
}

// ------------------------------------------------------------------ boot

function boot({ fresh = false, skipOnboarding = false } = {}) {
  state = fresh ? freshState() : loadState();
  if (skipOnboarding) state.onboarded = true;
  vfs = makeVfs(state);
  game.drafts = {};
  game.feedback = {};
  shell = new Shell({ vfs, state: state.shell, hooks: { hint: () => game.revealHint() } });

  // the saved directory might not exist any more (e.g. the player deleted it)
  try {
    const r = vfs.resolve(state.shell.cwd, '/', shell.player);
    if (r.node.type !== 'dir') throw new Error();
  } catch {
    state.shell.cwd = shell.player.home;
  }

  let lastWarnings = null;
  const output = $('term-output');
  const form = $('term-form');
  // Replace the elements so a reset does not stack event listeners.
  const newOutput = output.cloneNode(false);
  const newForm = form.cloneNode(true);
  output.replaceWith(newOutput);
  form.replaceWith(newForm);

  term = new TerminalView({
    shell,
    output: newOutput,
    form: newForm,
    input: newForm.querySelector('#term-input'),
    prompt: newForm.querySelector('#term-prompt'),
    onCommand: () => {
      const changed = evaluateTasks();
      const w = warningsKey();
      if (changed || w !== lastWarnings) {
        lastWarnings = w;
        renderAll();
      }
      persist();
    },
  });
  lastWarnings = warningsKey();

  const restored = !fresh && (state.shell.history.length > 0 || Object.keys(state.solved).length > 0);
  term.system('ArchiveOS 12 (simulated) · archive01 · Halcyon Ridge Observatory', 'hl');
  term.system(
    'This is a training simulation running in your browser. It is not Kali Linux or a real shell.\n' +
      "Type 'help' for the supported commands. New here? Start with:  ls   then   cat welcome.txt",
    'sys',
  );
  if (restored) term.system('Session restored: your files, history, notes and progress were saved in this browser.', 'muted');
  announceMission();

  renderAll();
  renderNotes();
  term.focus();

  if (!state.onboarded) {
    onboarding(() => {
      state.onboarded = true;
      persist();
      // after the dialog has finished returning focus
      setTimeout(() => term.focus(), 0);
    });
  }
}

function showCaseClosed() {
  const ms = (state.completedAt ?? Date.now()) - state.startedAt;
  const hints = Object.values(state.hints).reduce((a, b) => a + b, 0);
  const wrong = Object.values(state.attempts).reduce((a, b) => a + b, 0);
  caseClosed({ ms, hints, wrong }, resetCase);
}

function resetCase() {
  clearState();
  boot({ fresh: true, skipOnboarding: true });
  saveNow();
  selectTab('case');
  toast('The case has been reset.', 'info');
}

function setupChrome() {
  $('btn-help').addEventListener('click', helpModal);
  $('sim-badge').addEventListener('click', helpModal);
  $('btn-reset').addEventListener('click', () => confirmReset(resetCase));
  $('btn-clear').addEventListener('click', () => {
    term.clear();
    term.focus();
  });
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveNow();
  });
}

setupTabs();
setupChrome();
boot();
