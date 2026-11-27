import { h } from './dom.js';
import { DOCS, GUIDE_SECTIONS } from '../terminal/docs.js';
import { MISSIONS } from '../game/missions.js';

export function renderGuide(root, game) {
  const current = MISSIONS[game.state.mission].number;
  root.replaceChildren(
    h(
      'div',
      { class: 'guide' },
      h(
        'div',
        { class: 'sim-note' },
        h('b', {}, 'About this terminal. '),
        'It is a simulation running in your browser, not Kali Linux and not a real shell. It works on a built-in, fictional filesystem and supports the commands below (a documented subset of their real Linux options). Click any example to paste it into the terminal.',
      ),
      GUIDE_SECTIONS.map((s) =>
        h(
          'section',
          { class: `guide-section ${s.mission && s.mission > current ? 'is-later' : ''}` },
          h(
            'h3',
            {},
            s.title,
            s.mission ? h('span', { class: 'guide-tag' }, s.mission > current ? `Mission ${s.mission}` : `Mission ${s.mission}`) : null,
          ),
          s.names.map((n) => renderEntry(n, game)),
          s.mission === 3 ? permissionDecoder() : null,
        ),
      ),
      h(
        'section',
        { class: 'guide-section' },
        h('h3', {}, 'Shell features'),
        h(
          'ul',
          { class: 'feature-list' },
          h('li', {}, h('code', {}, 'a | b'), ' pipe: output of a becomes input of b'),
          h('li', {}, h('code', {}, '> file'), ' write output to a file (overwrite), ', h('code', {}, '>> file'), ' append'),
          h('li', {}, h('code', {}, '2>/dev/null'), ' discard error messages'),
          h('li', {}, h('code', {}, 'a ; b'), ' run both, ', h('code', {}, 'a && b'), ' run b only if a worked'),
          h('li', {}, h('code', {}, '"quotes"'), ' keep spaces together, ', h('code', {}, '*.log'), ' matches many names'),
          h('li', {}, h('code', {}, '~'), ' your home directory, ', h('code', {}, '..'), ' the parent directory, ', h('code', {}, '.'), ' here'),
        ),
      ),
    ),
  );
}

function renderEntry(name, game) {
  const d = DOCS[name];
  const el = h(
    'details',
    { class: 'guide-entry', id: `guide-${name === '|' ? 'pipe' : name}` },
    h('summary', {}, h('code', { class: 'guide-name' }, name), h('span', { class: 'guide-summary' }, d.summary)),
    h('div', { class: 'guide-usage' }, h('span', { class: 'muted' }, 'Usage: '), h('code', {}, d.usage)),
    d.examples?.length
      ? h(
          'ul',
          { class: 'guide-examples' },
          d.examples.map(([cmd, why]) =>
            h(
              'li',
              {},
              h('button', { class: 'example', type: 'button', title: 'Paste into the terminal', onclick: () => game.paste(cmd) }, cmd),
              why ? h('span', { class: 'muted' }, ` ${why}`) : null,
            ),
          ),
        )
      : null,
    d.notes ? h('p', { class: 'guide-notes' }, d.notes) : null,
  );
  return el;
}

/** Interactive helper: type a mode like 640 and see who can do what. */
function permissionDecoder() {
  const out = h('div', { class: 'decoder-out', 'aria-live': 'polite' });
  const input = h('input', {
    class: 'obj-input decoder-input',
    type: 'text',
    inputmode: 'numeric',
    maxlength: '3',
    value: '640',
    'aria-label': 'Three-digit permission mode',
  });
  const update = () => {
    const v = input.value.trim();
    if (!/^[0-7]{3}$/.test(v)) {
      out.replaceChildren(h('p', { class: 'muted' }, 'Type three digits from 0 to 7, like 640 or 666.'));
      return;
    }
    const rows = [
      ['owner', v[0]],
      ['group', v[1]],
      ['other', v[2]],
    ];
    const can = (d, bit) => (Number(d) & bit ? '✓' : '·');
    const str = rows
      .map(([, d]) => (Number(d) & 4 ? 'r' : '-') + (Number(d) & 2 ? 'w' : '-') + (Number(d) & 1 ? 'x' : '-'))
      .join('');
    out.replaceChildren(
      h('div', { class: 'decoder-string' }, h('code', { class: 'no-paste' }, '-' + str)),
      h(
        'table',
        { class: 'decoder-table' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'read'), h('th', {}, 'write'), h('th', {}, 'execute'))),
        h(
          'tbody',
          {},
          rows.map(([who, d]) =>
            h('tr', { class: who === 'other' && Number(d) ? 'warn' : '' }, h('th', {}, `${who} (${d})`), h('td', {}, can(d, 4)), h('td', {}, can(d, 2)), h('td', {}, can(d, 1))),
          ),
        ),
      ),
      Number(v[2]) & 4 ? h('p', { class: 'decoder-warn' }, 'Every account on the system can read this file.') : null,
    );
  };
  input.addEventListener('input', update);
  update();
  return h(
    'div',
    { class: 'decoder' },
    h('div', { class: 'decoder-head' }, h('b', {}, 'Permission decoder'), h('span', { class: 'muted' }, ' type a mode')),
    input,
    out,
  );
}
