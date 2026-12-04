import { mark } from './mark.js';

/*
 * Installs a getter the way the browser's own are: not enumerable. The stamp
 * goes on the getter (spackle-verify reads it there), and its name gets "get "
 * in front, as a native getter's does. A locked-down owner (frozen by the page)
 * costs that one member, not the whole install.
 */
export const defineGetter = (owner: any, key: any, getter: () => any): void => {
  mark(getter);
  try {
    Object.defineProperty(getter, 'name', { value: 'get ' + key, configurable: true });
  } catch (e) {
    // Silent on purpose: before ES2015 a function's name can't be changed (Chrome 38 throws here every load).
  }
  try {
    Object.defineProperty(owner, key, { configurable: true, enumerable: false, get: getter });
  } catch (e) {
    console.warn('@shim-works: could not install ' + String(key) + ', its owner is locked', e);
  }
};
