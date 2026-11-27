// Tiny DOM helpers. `html` is only ever used for content authored in this
// repository (mission text); anything the player types goes through textContent.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/**
 * Make <code> snippets that start with a known command clickable: clicking pastes
 * the command into the terminal input (it never runs it automatically).
 */
export function linkCommands(root, commandNames, paste) {
  for (const code of root.querySelectorAll('code')) {
    const text = code.textContent.trim();
    const first = text.split(/\s+/)[0];
    if (!commandNames.has(first) || code.closest('.no-paste')) continue;
    code.classList.add('paste');
    code.tabIndex = 0;
    code.setAttribute('role', 'button');
    code.title = 'Click to paste into the terminal';
    const go = () => paste(text);
    code.addEventListener('click', go);
    code.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        go();
      }
    });
  }
}
