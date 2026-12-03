#!/usr/bin/env node
/**
 * Run each built file in a fresh context with no Symbol, as on Safari 7.1/8
 * (Symbol arrived in Safari 9). verify-es5 only checks syntax; this catches
 * runtime needs the floor lacks. Each build must load, install (or not, for
 * the ponyfill), and abort a signal with a listener.
 *
 *   node scripts/check-no-symbol.mjs
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const failures = [];

const floorWindow = () => {
  const win = { Object, Function, Array, String, Number, TypeError, Error, Date, setTimeout, clearTimeout };
  win.window = win;
  win.self = win;
  return win;
};

const run = (file, ctx, cjs) => {
  vm.createContext(ctx);
  vm.runInContext('delete this.Symbol;', ctx);
  const source = readFileSync(file, 'utf8');
  try {
    if (cjs) vm.runInContext('(function (module, exports) {' + source + '\n})', ctx, { filename: file })(ctx.module, ctx.module.exports);
    else vm.runInContext(source, ctx, { filename: file });
  } catch (e) {
    failures.push(file + ': ' + e);
    return false;
  }
  return true;
};

const exercise = (file, AC) => {
  try {
    const c = new AC();
    let fired = 0;
    c.signal.addEventListener('abort', () => fired++);
    c.abort('why');
    if (fired !== 1 || c.signal.reason !== 'why' || Object.keys(c.signal).some((k) => k.charAt(0) !== '_')) {
      failures.push(file + ': abort did not work with no Symbol');
    }
  } catch (e) {
    failures.push(file + ': ' + e);
  }
};

{
  const win = floorWindow();
  if (run('dist/index.global.js', win)) {
    if (typeof win.AbortController !== 'function') failures.push('dist/index.global.js: AbortController not installed');
    else exercise('dist/index.global.js', win.AbortController);
  }
}

for (const [file, installs] of [['dist/index.js', true], ['dist/ponyfill.js', false]]) {
  const win = floorWindow();
  const module = { exports: {} };
  win.module = module;
  if (run(file, win, true)) {
    if (typeof module.exports.AbortController !== 'function') failures.push(file + ': exports.AbortController missing');
    else exercise(file, module.exports.AbortController);
    if (installs !== (typeof win.AbortController === 'function')) failures.push(file + ': AbortController ' + (installs ? 'not installed' : 'installed by the ponyfill'));
  }
}

if (failures.length) {
  for (const f of failures) console.error('  ✗ no-Symbol floor: ' + f);
  process.exit(1);
}
console.log('no-Symbol floor check clean (dist/index.global.js, dist/index.js, dist/ponyfill.js)');
