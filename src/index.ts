/**
 * Runtime polyfill entry. One import at the top of your app:
 *
 *   import "@shim-works/abort-controller";
 *
 * No AbortController (Chrome < 66, Safari < 12.1): installs AbortController and
 * AbortSignal. A native pair is never replaced; only the members it's missing
 * are added, built on the native controller: `reason` and abort(reason)
 * (Chrome < 98), AbortSignal.abort() (< 93), throwIfAborted() (< 100),
 * AbortSignal.timeout() (< 103), AbortSignal.any() (< 116).
 *
 * Installs on self, the page or a Web Worker, as the other AbortController
 * polyfills do.
 *
 * Want the classes without the globals? `@shim-works/abort-controller/ponyfill`.
 */
import { AbortController, AbortSignal } from './abort.js';
import { define, defineGetter } from './define.js';

const scope: any = self;
const NativeController = scope.AbortController;
const NativeSignal = scope.AbortSignal;

if (typeof NativeController !== 'function' || typeof NativeSignal !== 'function') {
  define(scope, 'AbortController', AbortController);
  define(scope, 'AbortSignal', AbortSignal);
} else {
  const statics: any = NativeSignal;
  /*
   * No `reason` (Chrome 66–97): abort(reason) keeps it on the signal before the
   * native abort fires, so listeners read it, and a getter hands it back. First,
   * so the fills below can pass reasons through.
   */
  if (!('reason' in NativeSignal.prototype)) {
    const REASON: any = typeof Symbol === 'function' ? Symbol('reason') : '_reason';
    const nativeAbort = NativeController.prototype.abort;
    define(NativeController.prototype, 'abort', function (this: any, reason?: any) {
      const signal = this.signal;
      if (!signal.aborted) {
        signal[REASON] = reason === undefined ? new DOMException('signal is aborted without reason', 'AbortError') : reason;
      }
      nativeAbort.call(this);
    });
    defineGetter(NativeSignal.prototype, 'reason', function (this: any) {
      return this[REASON];
    });
  }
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
      // Any iterable, as the spec: an array, a Set, a generator.
      const list: any[] = [];
      if (signals !== null && signals !== undefined && typeof signals.length === 'number') {
        for (let i = 0; i < signals.length; i++) {
          list.push(signals[i]);
        }
      } else if (signals !== null && signals !== undefined && typeof Symbol === 'function' && typeof signals[Symbol.iterator] === 'function') {
        const iterator = signals[Symbol.iterator]();
        for (let step = iterator.next(); !step.done; step = iterator.next()) {
          list.push(step.value);
        }
      } else {
        throw new TypeError("Failed to execute 'any' on 'AbortSignal': The provided value cannot be converted to a sequence.");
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
