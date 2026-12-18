#!/usr/bin/env node
/**
 * Source checks: facts about the files in src/, not about any engine. Run by
 * `npm run lint` (browsers have no fs). The same rules as fetch's and spackle's.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(resolve(root, f), 'utf8');
const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
};

// Strip comments and string literals so only real code is matched.
const code = (source) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, "''");

const abortSrc = code(read('src/abort.ts'));
const indexSrc = code(read('src/index.ts'));

/*
 * Self-shadowing: inside a module exporting AbortController, a bare
 * `typeof AbortController` tests the polyfill against itself. Read `window`.
 */
for (const [file, src] of [['src/abort.ts', abortSrc], ['src/index.ts', indexSrc]]) {
  check(!/(?<![.\w$])typeof\s+(AbortController|AbortSignal)\b/.test(src), 'self-shadowing: ' + file + ' probes a bare typeof AbortController / AbortSignal, read window');
}

// The ponyfill entry touches no globals.
check(!/define/.test(code(read('src/ponyfill.ts'))), 'ponyfill: src/ponyfill.ts must not use define()');

// No regex in src/abort.ts: nothing here parses text.
check(!/(?:^|[=(,:!&|?{};]\s*)\/(?![*/])(?:[^/\\\n]|\\.)+\/[gimsuy]*/m.test(abortSrc), 'regex literal in src/abort.ts');
check(!/\bRegExp\s*\(/.test(abortSrc), 'RegExp() in src/abort.ts');

/*
 * try/catch only where it's listed: off the create / add / remove path.
 *   2 at load: the DOMException and Event-retarget probes, once.
 *   2 in dispatchEvent: one per call site of a listener. A throwing listener
 *     must not stop the rest (the spec reports it and carries on); only runs
 *     when an event fires, i.e. on abort.
 *   1 in dispatchEvent: stopImmediatePropagation's wrapper on a real Event,
 *     only with more than one listener.
 */
{
  const tries = (abortSrc.match(/\btry\s*\{/g) || []).length;
  check(tries === 5, 'try/catch in src/abort.ts: ' + tries + ', expected the 5 listed in scripts/check-source.mjs');
}

/* Style: every if / else / for / while body in braces, no one-line `if (x) return`. */
for (const [file, src] of [['src/abort.ts', abortSrc], ['src/index.ts', indexSrc]]) {
  check(
    !/^\s*(?:\} )?(?:if|else if|for|while) \(.*\)\s*[^{\s].*;\s*$|^\s*(?:\} )?else (?!if\b)[^{\s]/m.test(src),
    'style: brace-less if / else / for / while body in ' + file,
  );
}

/*
 * Inline, spackle's island rule: no module-level helper in src/abort.ts, only
 * the constructors and these:
 *   abortSignal: the spec's one abort algorithm, run by abort(), a timeout
 *     firing and a foreign signal followed by any(). Inlined in all three it
 *     would be three copies of the dependents logic to keep in step.
 *     Measured, Chromium 41 (emulator, 2 runs each, 3 Dec 2026), inlined into
 *     abort() vs kept: level. abort 1,631 vs 1,595 ms, 146 vs 142 MB, GC pause
 *     35 vs 30 ms; churn 1,454 vs 1,472 ms, 112 MB either way; any() level.
 *   callOnabort: the onabort trampoline. It is a listener, so it has to be one
 *     shared function to be found again; not a helper.
 *   onTimeout: the timer callback every timeout() shares, so no closure per
 *     timeout; not a helper.
 * A new exception needs a measurement.
 */
{
  const allowed = ['abortSignal', 'callOnabort', 'onTimeout'];
  const helpers = [...abortSrc.matchAll(/^(?:export )?(?:const|let|var) ([A-Za-z_$][\w$]*) = (?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]*)?=>/gm)]
    .map((m) => m[1])
    .concat([...abortSrc.matchAll(/^(?:export )?function ([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]))
    .filter((name) => allowed.indexOf(name) === -1 && !/^[A-Z]/.test(name));
  check(helpers.length === 0, 'inline: helper functions in src/abort.ts: ' + helpers.join(', '));
}

/* The same for src/index.ts, with no exceptions: each fill is written where it installs. */
{
  const helpers = [...indexSrc.matchAll(/^(?:export )?(?:const|let|var) ([A-Za-z_$][\w$]*) = (?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]*)?=>/gm)]
    .map((m) => m[1])
    .concat([...indexSrc.matchAll(/^(?:export )?function ([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]));
  check(helpers.length === 0, 'inline: helper functions in src/index.ts: ' + helpers.join(', '));
}

if (failures.length) {
  for (const f of failures) console.error('  ✗ ' + f);
  process.exit(1);
}
console.log('source checks clean');
