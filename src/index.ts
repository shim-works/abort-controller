/**
 * Runtime polyfill entry. One import at the top of your app:
 *
 *   import "@shim-works/abort-controller";
 *
 * No AbortController (Chrome < 66, Safari < 12.1): installs AbortController and
 * AbortSignal. A native pair is never replaced; only the members it's missing
 * are added, built on the native controller: AbortSignal.abort() (Chrome < 93),
 * throwIfAborted() (< 100), AbortSignal.timeout() (< 103), AbortSignal.any() (< 116).
 *
 * Want the classes without the globals? `@shim-works/abort-controller/ponyfill`.
 */
import { AbortController, AbortSignal } from './abort.js';
import { define } from './define.js';

const win: any = window;
const NativeController = win.AbortController;
const NativeSignal = win.AbortSignal;

if (typeof NativeController !== 'function' || typeof NativeSignal !== 'function') {
  define(win, 'AbortController', AbortController);
  define(win, 'AbortSignal', AbortSignal);
} else {
  const statics: any = NativeSignal;
  if (typeof statics.abort !== 'function') {
    define(statics, 'abort', function (reason?: any) {
      const controller = new NativeController();
      controller.abort(reason);
      return controller.signal;
    });
  }
  if (typeof NativeSignal.prototype.throwIfAborted !== 'function') {
    define(NativeSignal.prototype, 'throwIfAborted', function (this: any) {
      if (this.aborted) {
        // A native AbortController means Chrome 66+ / Safari 12.1+: DOMException is constructible.
        throw this.reason !== undefined ? this.reason : new DOMException('signal is aborted without reason', 'AbortError');
      }
    });
  }
  if (typeof statics.timeout !== 'function') {
    define(statics, 'timeout', function (milliseconds: any) {
      const ms = Number(milliseconds);
      if (ms !== ms || ms < 0 || ms === Infinity) {
        throw new TypeError("Failed to execute 'timeout' on 'AbortSignal': Value is outside the 'unsigned long long' value range.");
      }
      const controller = new NativeController();
      setTimeout(function () {
        controller.abort(new DOMException('signal timed out', 'TimeoutError'));
      }, ms);
      return controller.signal;
    });
  }
  if (typeof statics.any !== 'function') {
    define(statics, 'any', function (signals: any) {
      const list: any[] = [];
      for (let i = 0; i < signals.length; i++) {
        list.push(signals[i]);
      }
      const controller = new NativeController();
      for (let i = 0; i < list.length; i++) {
        if (list[i].aborted) {
          controller.abort(list[i].reason);
          return controller.signal;
        }
      }
      const follow = function (this: any) {
        for (let i = 0; i < list.length; i++) {
          list[i].removeEventListener('abort', follow);
        }
        controller.abort(this.reason);
      };
      for (let i = 0; i < list.length; i++) {
        list[i].addEventListener('abort', follow);
      }
      return controller.signal;
    });
  }
}

export { AbortController, AbortSignal };
