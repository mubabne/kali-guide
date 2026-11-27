// DOM view of the terminal: renders output events, reads input, history and Tab completion.
// All command behaviour lives in the Shell; this file only displays it.

const MAX_BLOCKS = 400;

export class TerminalView {
  constructor({ shell, output, form, input, prompt, onCommand }) {
    this.shell = shell;
    this.output = output;
    this.form = form;
    this.input = input;
    this.promptEl = prompt;
    this.onCommand = onCommand;
    this.historyIndex = null;
    this.draft = '';

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.submit();
    });
    input.addEventListener('keydown', (e) => this.onKey(e));
    output.addEventListener('click', () => {
      if (!window.getSelection()?.toString()) input.focus();
    });
    this.renderPrompt();
  }

  focus() {
    this.input.focus({ preventScroll: true });
  }

  renderPrompt() {
    const p = this.shell.prompt();
    this.promptEl.replaceChildren(promptNodes(p));
  }

  /** Put a command into the input line without running it. */
  paste(text) {
    this.input.value = text;
    this.focus();
    this.input.setSelectionRange(text.length, text.length);
  }

  submit() {
    const line = this.input.value;
    this.input.value = '';
    this.historyIndex = null;
    this.draft = '';
    this.echo(line);
    if (!line.trim()) return;
    const result = this.shell.run(line);
    if (result.clear) this.clear();
    else this.printEvents(result.events);
    this.renderPrompt();
    this.onCommand?.(line, result);
  }

  echo(line) {
    const block = this.newBlock('echo');
    block.append(promptNodes(this.shell.prompt()));
    block.append(document.createTextNode(line));
  }

  printEvents(events) {
    if (!events.length) return;
    const block = this.newBlock();
    for (const e of events) {
      const span = document.createElement('span');
      span.textContent = e.text;
      const cls = e.stream === 'err' ? 'err' : e.cls;
      if (cls) span.className = 't-' + cls;
      block.append(span);
    }
    this.scrollToEnd();
  }

  /** System message (not command output), e.g. a mission event. */
  system(text, cls = 'sys') {
    const block = this.newBlock('note');
    const span = document.createElement('span');
    span.className = 't-' + cls;
    span.textContent = text;
    block.append(span);
    this.scrollToEnd();
  }

  newBlock(kind = 'out') {
    const block = document.createElement('div');
    block.className = 'blk blk-' + kind;
    this.output.append(block);
    while (this.output.childElementCount > MAX_BLOCKS) this.output.firstElementChild.remove();
    return block;
  }

  clear() {
    this.output.replaceChildren();
  }

  scrollToEnd() {
    this.output.scrollTop = this.output.scrollHeight;
  }

  onKey(e) {
    const h = this.shell.state.history;
    if (e.key === 'ArrowUp') {
      if (!h.length) return;
      e.preventDefault();
      if (this.historyIndex === null) {
        this.draft = this.input.value;
        this.historyIndex = h.length;
      }
      this.historyIndex = Math.max(this.historyIndex - 1, 0);
      this.paste(h[this.historyIndex]);
    } else if (e.key === 'ArrowDown') {
      if (this.historyIndex === null) return;
      e.preventDefault();
      this.historyIndex++;
      if (this.historyIndex >= h.length) {
        this.historyIndex = null;
        this.paste(this.draft);
      } else {
        this.paste(h[this.historyIndex]);
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      this.complete();
    } else if (e.key === 'l' && e.ctrlKey) {
      e.preventDefault();
      this.clear();
    } else if (e.key === 'c' && e.ctrlKey) {
      if (this.input.selectionStart !== this.input.selectionEnd) return; // allow copying selected text
      e.preventDefault();
      this.echo(this.input.value + '^C');
      this.input.value = '';
      this.historyIndex = null;
    }
  }

  complete() {
    const pos = this.input.selectionStart ?? this.input.value.length;
    const before = this.input.value.slice(0, pos);
    const after = this.input.value.slice(pos);
    const { start, token, options } = this.shell.complete(before);
    if (!options.length) return;
    let insert;
    if (options.length === 1) {
      const o = options[0];
      insert = o.text + (o.dir ? '/' : ' ');
    } else {
      const common = commonPrefix(options.map((o) => o.text));
      if (common.length > token.length) {
        insert = common;
      } else {
        this.echo(this.input.value);
        this.printEvents([
          { stream: 'out', text: options.map((o) => (o.name ?? o.text) + (o.dir ? '/' : '')).join('  ') + '\n', cls: 'muted' },
        ]);
        return;
      }
    }
    const value = before.slice(0, start) + insert + after;
    this.input.value = value;
    const caret = start + insert.length;
    this.input.setSelectionRange(caret, caret);
  }
}

function commonPrefix(list) {
  let p = list[0];
  for (const s of list) while (!s.startsWith(p)) p = p.slice(0, -1);
  return p;
}

function promptNodes({ user, host, cwd }) {
  const frag = document.createDocumentFragment();
  const add = (text, cls) => {
    const s = document.createElement('span');
    s.className = cls;
    s.textContent = text;
    frag.append(s);
  };
  add(`${user}@${host}`, 'p-user');
  add(':', 'p-sep');
  add(cwd, 'p-cwd');
  add('$ ', 'p-sep');
  return frag;
}
