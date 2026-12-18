import { mark } from './mark.js';

/*
 * Installs a method or constructor the way the browser's own are: not
 * enumerable, so `for (const key in window)` doesn't list it. A locked-down
 * owner (frozen by the page) costs that one member, not the whole install.
 *
 * Old engines make some DOM methods writable but not configurable
 * (EventTarget.prototype.addEventListener on Chromium 41, checked
 * 2026-12-18): defineProperty throws there, a plain assignment works, and the
 * method stays enumerable as the engine had it.
 */
export const define = (owner: any, key: any, value: any): void => {
  try {
    Object.defineProperty(owner, key, { value: value, writable: true, enumerable: false, configurable: true });
  } catch (e) {
    let assignError: any = null;
    try {
      owner[key] = value;
    } catch (error) {
      // Kept for the warning below, which reports both.
      assignError = error;
    }
    if (owner[key] !== value) {
      console.warn('@shim-works: could not install ' + String(key) + ', its owner is locked', e, assignError);
      return;
    }
  }
  try {
    Object.defineProperty(value, 'name', { value: key, configurable: true });
  } catch (e) {
    // Silent on purpose: before ES2015 a function's name can't be changed (Chrome 38 throws here every load).
  }
  mark(value);
};
