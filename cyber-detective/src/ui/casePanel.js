import { h, linkCommands } from './dom.js';
import { MISSIONS } from '../game/missions.js';

/**
 * Renders the active mission: story, concept, objectives, hints, debrief,
 * plus a "case file" of finished missions.
 * `game` is the controller from main.js.
 */
export function renderCase(root, game) {
  const { state } = game;
  const mission = MISSIONS[state.mission];
  const done = game.missionComplete(mission);
  const scrollTop = root.scrollTop;

  const view = h(
    'div',
    { class: 'case' },
    h(
      'header',
      { class: 'mission-head' },
      h('div', { class: 'kicker' }, `Mission ${mission.number} of ${MISSIONS.length}`),
      h('h2', {}, mission.title),
      h('div', { class: 'location' }, mission.location),
    ),
    h('div', { class: 'story' }, mission.story.map((p) => h('p', { html: p }))),
    renderConcept(mission),
    h(
      'div',
      { class: 'learn' },
      h('span', { class: 'learn-label' }, 'Commands for this mission:'),
      mission.learn.map((c) =>
        h('button', { class: 'chip', type: 'button', title: `Open ${c} in the field guide`, onclick: () => game.showGuide(c) }, c),
      ),
    ),
    h(
      'section',
      { class: 'objectives', 'aria-label': 'Objectives' },
      h('h3', {}, 'Objectives'),
      mission.objectives.map((o, i) => renderObjective(o, i, game)),
    ),
    renderWarnings(mission, game),
    done ? renderDebrief(mission, game) : renderHints(mission, game),
    renderCaseFile(game),
  );

  root.replaceChildren(view);
  linkCommands(view, game.commandNames, game.paste);
  root.scrollTop = scrollTop;
}

function renderConcept(mission) {
  const c = mission.concept;
  if (!c) return null;
  return h(
    'div',
    { class: 'concept' },
    h('div', { class: 'concept-title' }, c.title),
    c.diagram ? permissionDiagram() : h('p', { html: c.body }),
  );
}

export function permissionDiagram() {
  const seg = (chars, cls, who, detail) =>
    h(
      'div',
      { class: `perm-seg ${cls}` },
      h('code', { class: 'perm-chars no-paste' }, chars),
      h('div', { class: 'perm-who' }, who),
      h('div', { class: 'perm-detail' }, detail),
    );
  return h(
    'div',
    { class: 'perm-diagram' },
    h('p', {}, 'In ', h('code', { class: 'no-paste' }, 'ls -l'), ' output, the first column is a permission string. Read it in four parts:'),
    h(
      'div',
      { class: 'perm-row', role: 'img', 'aria-label': 'Permission string -rw-r----- split into type, owner, group and other' },
      seg('-', 'perm-type', 'type', '- file, d dir'),
      seg('rw-', 'perm-owner', 'owner', 'the file\'s user'),
      seg('r--', 'perm-group', 'group', 'members of its group'),
      seg('---', 'perm-other', 'other', 'everyone else'),
    ),
    h(
      'p',
      { class: 'perm-math' },
      'r = 4, w = 2, x = 1. Add them per part: ',
      h('code', { class: 'no-paste' }, 'rw- r-- ---'),
      ' = 6 4 0 = ',
      h('b', {}, '640'),
      '. Linux checks in order: owner? then group? otherwise ',
      h('b', {}, 'other'),
      '.',
    ),
  );
}

function renderObjective(o, i, game) {
  const solved = game.isSolved(o.id);
  const fb = game.feedback[o.id];
  const card = h('div', { class: `objective ${solved ? 'is-solved' : ''} kind-${o.kind}` });
  const num = h('span', { class: 'obj-num', 'aria-hidden': 'true' }, solved ? '✓' : String(i + 1));
  const label = h('div', { class: 'obj-prompt', id: `p-${o.id}` }, o.prompt);
  card.append(h('div', { class: 'obj-head' }, num, label));

  if (o.kind === 'task') {
    const status = game.taskStatus(o);
    card.append(
      h(
        'div',
        { class: `task-status ${status.ok ? 'ok' : 'pending'}`, role: 'status' },
        h('span', { class: 'task-dot', 'aria-hidden': 'true' }),
        status.ok ? 'Done. Verified against the live system.' : status.msg ?? 'Not done yet.',
      ),
    );
  } else if (solved) {
    const ans = game.state.answers[o.id];
    const shown = o.kind === 'choice' ? o.options.find((x) => x.id === ans)?.label : ans;
    card.append(h('div', { class: 'obj-answer' }, h('span', { class: 'muted' }, 'Your answer: '), shown ?? ''));
  } else if (o.kind === 'text') {
    const input = h('input', {
      class: 'obj-input',
      type: 'text',
      placeholder: o.placeholder ?? '',
      'aria-labelledby': `p-${o.id}`,
      spellcheck: 'false',
      autocapitalize: 'off',
      value: game.drafts[o.id] ?? '',
      oninput: (e) => (game.drafts[o.id] = e.target.value),
    });
    const form = h(
      'form',
      {
        class: 'obj-form',
        onsubmit: (e) => {
          e.preventDefault();
          game.submit(o.id, input.value);
        },
      },
      input,
      h('button', { class: 'btn btn-primary', type: 'submit' }, 'Check'),
    );
    card.append(form);
  } else if (o.kind === 'choice') {
    const name = `choice-${o.id}`;
    const form = h(
      'form',
      {
        class: 'obj-choices',
        onsubmit: (e) => {
          e.preventDefault();
          const picked = form.querySelector('input:checked');
          if (picked) game.submit(o.id, picked.value);
          else game.setFeedback(o.id, 'Pick one option first.');
        },
      },
      h(
        'fieldset',
        {},
        h('legend', { class: 'sr-only' }, o.prompt),
        o.options.map((opt) =>
          h(
            'label',
            { class: 'choice' },
            h('input', {
              type: 'radio',
              name,
              value: opt.id,
              checked: game.drafts[o.id] === opt.id,
              onchange: () => (game.drafts[o.id] = opt.id),
            }),
            h('span', {}, opt.label),
          ),
        ),
      ),
      h('button', { class: 'btn btn-primary', type: 'submit' }, 'Check'),
    );
    card.append(form);
  }

  if (!solved && fb) card.append(h('div', { class: 'obj-feedback', role: 'alert' }, fb));
  if (solved) card.append(h('div', { class: 'obj-why' }, h('span', { class: 'why-label' }, 'Why it matters'), h('span', { html: o.why })));
  return card;
}

function renderWarnings(mission, game) {
  const list = mission.warnings?.({ vfs: game.vfs }) ?? [];
  if (!list.length) return null;
  return h('div', { class: 'warnings', role: 'alert' }, list.map((w) => h('p', {}, '⚠ ', w)));
}

function renderHints(mission, game) {
  const used = game.state.hints[mission.id] ?? 0;
  const remaining = mission.hints.length - used;
  return h(
    'section',
    { class: 'hints', 'aria-label': 'Hints' },
    h(
      'div',
      { class: 'hints-head' },
      h('h3', {}, 'Stuck?'),
      remaining > 0
        ? h(
            'button',
            { class: 'btn btn-ghost', type: 'button', onclick: () => game.revealHint() },
            used ? `Next hint (${used + 1} of ${mission.hints.length})` : `Show a hint (1 of ${mission.hints.length})`,
          )
        : h('span', { class: 'muted' }, 'All hints shown'),
    ),
    used
      ? h(
          'ol',
          { class: 'hint-list' },
          mission.hints.slice(0, used).map((t) => h('li', { html: t })),
        )
      : h('p', { class: 'muted small' }, 'Hints get more specific each time. Try exploring first: wrong answers cost nothing.'),
  );
}

function renderDebrief(mission, game) {
  const last = game.state.mission === MISSIONS.length - 1;
  return h(
    'section',
    { class: 'debrief', 'aria-label': 'Mission debrief' },
    h('div', { class: 'debrief-badge' }, 'Mission complete'),
    h('h3', {}, 'Debrief'),
    mission.debrief.map((p) => h('p', { html: p })),
    h(
      'button',
      { class: 'btn btn-primary btn-wide', type: 'button', onclick: () => game.advance() },
      last ? 'Close the case →' : `Start Mission ${mission.number + 1}: ${MISSIONS[game.state.mission + 1].title} →`,
    ),
  );
}

function renderCaseFile(game) {
  const finished = MISSIONS.slice(0, game.state.mission);
  if (!finished.length) return null;
  return h(
    'section',
    { class: 'casefile', 'aria-label': 'Case file: finished missions' },
    h('h3', {}, 'Case file'),
    finished.map((m) =>
      h(
        'details',
        { class: 'casefile-item' },
        h('summary', {}, h('span', { class: 'tick', 'aria-hidden': 'true' }, '✓'), ` Mission ${m.number}: ${m.title}`),
        h(
          'dl',
          {},
          m.objectives.map((o) => {
            const a = game.state.answers[o.id];
            const shown = o.kind === 'choice' ? o.options.find((x) => x.id === a)?.label : o.kind === 'task' ? 'Done' : a;
            return [h('dt', {}, o.prompt), h('dd', {}, shown ?? '')];
          }),
        ),
        h('div', { class: 'casefile-debrief' }, m.debrief.map((p) => h('p', { html: p }))),
      ),
    ),
  );
}
