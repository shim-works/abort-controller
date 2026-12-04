/**
 * Runtime polyfill entry. One import at the top of your app:
 *
 *   import '@shim-works/abort-controller';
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
 * A native fetch with no AbortController (Chrome 42–65, Safari 10.1–12.0)
 * ignores a signal. Where ours installs and fetch is the engine's own (not a
 * polyfill, which handles signals itself), fetch and Request are wrapped, as
 * abortcontroller-polyfill does: aborting rejects the promise with the
 * signal's reason. The engine can't cancel its own request, so the download
 * finishes in the background and is thrown away. The ponyfill entry never wraps.
 *
 * Want the classes without the globals? `@shim-works/abort-controller/ponyfill`.
 */
import { define } from './define.js';
import { defineGetter } from './define-getter.js';
import { AbortController, AbortSignal } from './abort.js';

// Node (server rendering, test runners) has no self: use its global, where a current Node has nothing to fill.
const scope: any = typeof self !== 'undefined' ? self : globalThis;
const NativeController = scope.AbortController;
const NativeSignal = scope.AbortSignal;
const hasNativePair = typeof NativeController === 'function' && typeof NativeSignal === 'function';

/*
 * The init the engine sees has no signal: an engine with fetch but no
 * AbortSignal ignores it anyway, and one that checks (a test browser with the
 * natives removed) would throw on ours. Copied only when there is one.
 */
const toInitWithoutSignal = (init: any): any => {
  const copy: any = {};
  for (const name in init) {
    if (name !== 'signal') {
      copy[name] = init[name];
    }
  }
  return copy;
};

/* Whether fetch(input, init) or new Request(input, init) was given a signal in init. */
const hasInitSignal = (init: any): boolean => !!init && init.signal !== undefined;

if (!hasNativePair) {
  define(scope, 'AbortController', AbortController);
  define(scope, 'AbortSignal', AbortSignal);
  const nativeFetch = scope.fetch;
  const isNativeFetch = typeof nativeFetch === 'function' && nativeFetch.polyfill !== true;
  if (isNativeFetch) {
    const NativeRequest = scope.Request;
    const isRequestWithoutSignal = typeof NativeRequest === 'function' && !('signal' in NativeRequest.prototype);
    if (isRequestWithoutSignal) {
      // A classic function: it's called with `new`, and returns the native Request it builds.
      const SignalRequest: any = function Request(input: any, init?: any) {
        let signal: any;
        let plainInit = init;
        if (hasInitSignal(init)) {
          signal = init.signal;
          plainInit = toInitWithoutSignal(init);
        } else if (input instanceof NativeRequest) {
          signal = (input as any).signal;
        }
        const request = new NativeRequest(input, plainInit);
        if (signal !== undefined && signal !== null) {
          Object.defineProperty(request, 'signal', { value: signal, configurable: true });
        }
        return request;
      };
      SignalRequest.prototype = NativeRequest.prototype;
      define(scope, 'Request', SignalRequest);
    }
    define(scope, 'fetch', (input: any, init?: any) => {
      let signal: any;
      let plainInit = init;
      if (hasInitSignal(init)) {
        signal = init.signal;
        plainInit = toInitWithoutSignal(init);
      } else if (input !== null && typeof input === 'object') {
        signal = input.signal;
      }
      if (signal === undefined || signal === null) {
        return nativeFetch.call(scope, input, init);
      }
      if (signal.aborted) {
        // Rejects a microtask later, after the caller's handler is attached: a promise rejected
        // before it has a handler froze Chromium 41 (see @shim-works/fetch's json()).
        return Promise.resolve(signal.reason).then((reason: any) => {
          throw reason;
        });
      }
      return new Promise((resolve, reject) => {
        const onAbort = () => {
          reject(signal.reason);
        };
        signal.addEventListener('abort', onAbort);
        nativeFetch.call(scope, input, plainInit).then(
          (response: any) => {
            signal.removeEventListener('abort', onAbort);
            resolve(response);
          },
          (error: any) => {
            signal.removeEventListener('abort', onAbort);
            reject(error);
          },
        );
      });
    });
  }
} else {
  const statics: any = NativeSignal;
  /*
   * No `reason` (Chrome 66–97): abort(reason) keeps it on the signal before the
   * native abort fires, so listeners can read it, and a getter hands it back.
   * Filled first, so the fills below can pass reasons through.
   */
  if (!('reason' in NativeSignal.prototype)) {
    const REASON: any = typeof Symbol === 'function' ? Symbol('reason') : '_reason';
    const nativeAbort = NativeController.prototype.abort;
    define(NativeController.prototype, 'abort', function (this: any, reason?: any) {
      const signal = this.signal;
      if (!signal.aborted) {
        if (reason === undefined) {
          signal[REASON] = new DOMException('signal is aborted without reason', 'AbortError');
        } else {
          signal[REASON] = reason;
        }
      }
      nativeAbort.call(this);
    });
    defineGetter(NativeSignal.prototype, 'reason', function (this: any) {
      return this[REASON];
    });
  }
  if (typeof statics.abort !== 'function') {
    define(statics, 'abort', (reason?: any) => {
      const controller = new NativeController();
      controller.abort(reason);
      return controller.signal;
    });
  }
  if (typeof NativeSignal.prototype.throwIfAborted !== 'function') {
    define(NativeSignal.prototype, 'throwIfAborted', function (this: any) {
      if (!this.aborted) {
        return;
      }
      // A native AbortController means Chrome 66+ / Safari 12.1+, where DOMException can be constructed.
      if (this.reason !== undefined) {
        throw this.reason;
      }
      throw new DOMException('signal is aborted without reason', 'AbortError');
    });
  }
  if (typeof statics.timeout !== 'function') {
    define(statics, 'timeout', (milliseconds: any) => {
      const ms = Number(milliseconds);
      const isOutOfRange = isNaN(ms) || ms < 0 || ms === Infinity;
      if (isOutOfRange) {
        const message = "Failed to execute 'timeout' on 'AbortSignal': Value is outside the 'unsigned long long' value range.";
        throw new TypeError(message);
      }
      const controller = new NativeController();
      setTimeout(() => {
        controller.abort(new DOMException('signal timed out', 'TimeoutError'));
      }, ms);
      return controller.signal;
    });
  }
  if (typeof statics.any !== 'function') {
    define(statics, 'any', (signals: any) => {
      // Any iterable, as the spec says: an array, a Set, a generator.
      const list: any[] = [];
      const isMissing = signals === null || signals === undefined;
      const isArrayLike = !isMissing && typeof signals.length === 'number';
      if (isArrayLike) {
        for (let i = 0; i < signals.length; i++) {
          list.push(signals[i]);
        }
      } else {
        const hasSymbol = typeof Symbol === 'function';
        const isIterable = !isMissing && hasSymbol && typeof signals[Symbol.iterator] === 'function';
        if (!isIterable) {
          throw new TypeError("Failed to execute 'any' on 'AbortSignal': The provided value cannot be converted to a sequence.");
        }
        const iterator = signals[Symbol.iterator]();
        for (let step = iterator.next(); !step.done; step = iterator.next()) {
          list.push(step.value);
        }
      }
      const controller = new NativeController();
      for (let i = 0; i < list.length; i++) {
        if (list[i].aborted) {
          controller.abort(list[i].reason);
          return controller.signal;
        }
      }
      // A classic function: it reads the aborting signal as `this`.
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
