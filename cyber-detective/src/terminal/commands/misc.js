import { command, parseFlags, longDate } from './util.js';
import { DOCS, GUIDE_SECTIONS } from '../docs.js';

export const SIM_NOTICE =
  'This is a SIMULATED Linux terminal running in your browser. It does not run Kali Linux\n' +
  'or a real shell: commands work on a fictional, built-in filesystem and support a\n' +
  'documented subset of real Linux options.';

function docFor(name) {
  return DOCS[name];
}

export function renderDoc(name, out) {
  const d = docFor(name);
  out(`${name}`, 'hl');
  out(` - ${d.summary}\n\n`);
  out('Usage: ', 'muted');
  out(d.usage + '\n');
  if (d.examples?.length) {
    out('\nExamples:\n', 'muted');
    const w = Math.max(...d.examples.map(([c]) => c.length));
    for (const [c, why] of d.examples) {
      out('  ' + c.padEnd(w), 'cmd');
      out(why ? `   # ${why}\n` : '\n', 'muted');
    }
  }
  if (d.notes) out(`\nNote: ${d.notes}\n`);
}

export const help = command(DOCS.help, ({ args, out, err }) => {
  if (args[0]) {
    const name = args[0] === 'pipe' ? '|' : args[0];
    if (!docFor(name)) {
      err(`help: no help topic for '${args[0]}'. Type 'help' for the list.`);
      return 1;
    }
    renderDoc(name, out);
    return 0;
  }
  out(SIM_NOTICE + '\n\n', 'sys');
  for (const section of GUIDE_SECTIONS) {
    out(section.title + '\n', 'hl');
    for (const n of section.names) {
      out('  ' + n.padEnd(9), 'cmd');
      out(DOCS[n].summary.split('. ')[0].replace(/\.$/, '') + '\n');
    }
    out('\n');
  }
  out('Type ', 'muted');
  out('help <command>', 'cmd');
  out(' for examples. Tab completes names; Up/Down recall history; Ctrl+L clears.\n', 'muted');
  out('Shell features: pipes (|), redirects (> >> 2> 2>/dev/null), ; && ||, quotes, * globs, ~ and $HOME.\n', 'muted');
});

export const man = command(DOCS.man, (io) => {
  if (!io.args[0]) {
    io.err('What manual page do you want?\nFor example, try \'man ls\'.');
    return 1;
  }
  return help.run(io);
});

export const clear = command(DOCS.clear, ({ ctx }) => {
  ctx.result.clear = true;
});

export const history = command(DOCS.history, ({ args, ctx, out }) => {
  const h = ctx.shell.state.history;
  const n = args[0] ? parseInt(args[0], 10) : h.length;
  const start = Math.max(h.length - (Number.isNaN(n) ? h.length : n), 0);
  for (let i = start; i < h.length; i++) out(`${String(i + 1).padStart(5)}  ${h[i]}\n`);
});

export const date = command(DOCS.date, ({ ctx, out }) => out(longDate(ctx.vfs.clock()) + '\n'));

export const hostname = command(DOCS.hostname, ({ ctx, out }) => {
  out(ctx.vfs.readSystemFile('/etc/hostname').trim() + '\n');
});

export const uname = command(DOCS.uname, ({ args, ctx, out }) => {
  const { flags } = parseFlags('uname', args, { bool: 'asnrmo' });
  const host = ctx.vfs.readSystemFile('/etc/hostname').trim();
  if (flags.a) out(`Linux ${host} 6.1.0-sim #1 SMP (simulated kernel) x86_64 GNU/Linux\n`);
  else if (flags.n) out(host + '\n');
  else if (flags.r) out('6.1.0-sim\n');
  else out('Linux\n');
});

export const hint = command(DOCS.hint, ({ ctx, out }) => {
  const text = ctx.hooks.hint?.();
  if (!text) {
    out('No hints available right now.\n', 'muted');
    return;
  }
  out('Hint: ', 'hl');
  out(text + '\n', 'sys');
});

export const exit = command(
  { usage: 'exit', summary: 'Not available here.', examples: [] },
  ({ err }) => {
    err('exit: this investigation terminal stays open. Use "Reset case" in the toolbar to start over.');
    return 1;
  },
);
