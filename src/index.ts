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
 * finishes in the background and is thrown away. request.clone() keeps the
 * signal, and a Request made without one gets a fresh one, as the spec says.
 * On Chrome 66–97 a Request's own signal reads the reason of the one it follows,
 * and the engine's fetch is wrapped to reject with the signal's reason.
 *
 * addEventListener(type, listener, { signal }) on every EventTarget, where
 * the engine ignores the option (Chrome < 90, Safari < 15). The ponyfill entry
 * never wraps or patches anything.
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
        const hasInitSignal = !!init && init.signal !== undefined;
        if (hasInitSignal) {
          signal = init.signal;
          /*
           * The init the engine sees has no signal: an engine with fetch but no
           * AbortSignal ignores it anyway, and one that checks (a test browser
           * with the natives removed) would throw on ours. Copied only when
           * there is one. Written here and again in fetch below: island rule.
           */
          plainInit = {};
          for (const name in init) {
            if (name !== 'signal') {
              plainInit[name] = init[name];
            }
          }
        } else if (input instanceof NativeRequest) {
          signal = (input as any).signal;
        }
        // Every Request has a signal, as the spec says: a fresh one when none was given (or null was).
        if (signal === undefined || signal === null) {
          signal = new (AbortController as any)().signal;
        }
        const request = new NativeRequest(input, plainInit);
        Object.defineProperty(request, 'signal', { value: signal, configurable: true });
        return request;
      };
      SignalRequest.prototype = NativeRequest.prototype;
      define(scope, 'Request', SignalRequest);
      /*
       * The engine's clone() makes a new Request without our own `signal`
       * property, so fetch(request.clone()) would ignore an abort. The clone
       * shares the original's signal: aborting one aborts both, as the spec's
       * following signal does.
       */
      const nativeClone = NativeRequest.prototype.clone;
      define(NativeRequest.prototype, 'clone', function (this: any) {
        const copy = nativeClone.call(this);
        if (this.signal !== undefined) {
          Object.defineProperty(copy, 'signal', { value: this.signal, configurable: true });
        }
        return copy;
      });
    }
    define(scope, 'fetch', (input: any, init?: any) => {
      let signal: any;
      let plainInit = init;
      const hasInitSignal = !!init && init.signal !== undefined;
      if (hasInitSignal) {
        signal = init.signal;
        // As in Request above: the engine gets the init without the signal.
        plainInit = {};
        for (const name in init) {
          if (name !== 'signal') {
            plainInit[name] = init[name];
          }
        }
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
    /*
     * A signal the engine aborts itself never went through abort() above: a
     * Request's signal, which follows the one it was given. It reads its
     * source's reason (recorded by the Request fill below), else the default.
     */
    const SOURCE: any = typeof Symbol === 'function' ? Symbol('source') : '_source';
    defineGetter(NativeSignal.prototype, 'reason', function (this: any) {
      const reason = this[REASON];
      if (reason !== undefined || !this.aborted) {
        return reason;
      }
      const source = this[SOURCE];
      if (source !== undefined) {
        this[REASON] = source.reason;
      } else {
        this[REASON] = new DOMException('signal is aborted without reason', 'AbortError');
      }
      return this[REASON];
    });
    /*
     * new Request(input, { signal }) and clone() give the request a new signal
     * that follows the given one. Record which, so its reason can be read off it.
     */
    const NativeRequest = scope.Request;
    const hasRequestSignal = typeof NativeRequest === 'function' && 'signal' in NativeRequest.prototype;
    if (hasRequestSignal) {
      // A classic function: it's called with `new`, and returns the native Request it builds.
      const SourceRequest: any = function Request(input: any, init?: any) {
        const request = new NativeRequest(input, init);
        let source: any = null;
        const hasInitSignal = !!init && init.signal !== undefined;
        if (hasInitSignal) {
          source = init.signal;
        } else if (input instanceof NativeRequest) {
          source = (input as any).signal;
        }
        if (source !== null) {
          request.signal[SOURCE] = source;
        }
        return request;
      };
      SourceRequest.prototype = NativeRequest.prototype;
      define(scope, 'Request', SourceRequest);
      const nativeClone = NativeRequest.prototype.clone;
      define(NativeRequest.prototype, 'clone', function (this: any) {
        const copy = nativeClone.call(this);
        copy.signal[SOURCE] = this.signal;
        return copy;
      });
    }
    /*
     * The engine's fetch aborts, but rejects with its own AbortError ("The user
     * aborted a request."), not the signal's reason, so AbortSignal.timeout()
     * gave an AbortError and abort('why') lost 'why'. Wrapped to hand back the
     * reason. A fetch with no signal goes straight through.
     *
     * ponytail: a body read (text(), json()) after the abort still rejects
     * with the engine's AbortError; that would mean wrapping every Response
     * reader. Add it if apps read bodies of aborted requests.
     */
    const nativeFetch = scope.fetch;
    const isNativeFetch = typeof nativeFetch === 'function' && nativeFetch.polyfill !== true;
    if (isNativeFetch) {
      // The rejection handler for every signalled fetch, bound to its signal: no closure per call.
      const rejectWithReason = function (this: any, error: any) {
        const isAbort = this.aborted && error !== null && typeof error === 'object' && error.name === 'AbortError';
        if (isAbort) {
          throw this.reason;
        }
        throw error;
      };
      define(scope, 'fetch', function (input: any, init?: any) {
        const pending = nativeFetch.call(scope, input, init);
        let signal: any = null;
        const hasInitSignal = !!init && init.signal !== undefined;
        if (hasInitSignal) {
          signal = init.signal;
        } else if (input !== null && typeof input === 'object' && input.signal !== undefined) {
          signal = input.signal;
        }
        if (signal === null) {
          return pending;
        }
        /*
         * PERF: breaking syntax rules here: bind, not an arrow. An arrow would
         * capture signal, and old V8 then allocates a scope on every call of
         * this function, the calls with no signal too (measured in
         * @shim-works/fetch: +8.6 MB garbage, Chromium 41, 2 Dec 2026).
         */
        return pending.then(undefined, rejectWithReason.bind(signal));
      });
    }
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

/*
 * addEventListener(type, listener, { signal }) on every EventTarget (elements,
 * window, document, XHR, a native AbortSignal): the listener comes off when
 * that signal aborts. Engines before Chrome 90 / Safari 15 ignore the option.
 * Found out by asking: a native that supports it reads `signal` off the options.
 * All four probe at load; EventTarget.prototype owns addEventListener on every
 * one of them (Chromium 41–78, checked 2026-12-18).
 *
 * Chrome < 49 reads any options object as `true` (capture), so there the
 * object is turned into its capture flag on the way in, in both methods. A
 * page with options objects gets them right there too, signal or not.
 *
 * Each signalled listener gets one remover: a plain object listening on the
 * signal through `handleEvent`, holding what to remove. No function per
 * listener. Chromium 41, 100,000 listeners torn down by abort, medians of 5,
 * 18 Dec 2026: a bound function per listener freed 72.1 MB, these objects
 * 30.8 MB, the same teardown written by hand 41.1 MB.
 * The target keeps its removers in an array, so removeEventListener can take
 * one off the signal: a long-lived signal doesn't keep one per listener removed
 * by hand. A removed slot is filled with the last remover (no splice, no new
 * array). Targets that never get a signal pay one missing-property read per
 * removeEventListener.
 *
 * ponytail: `once` (Chrome < 55) and `passive` (< 51) are not filled; a `once`
 * listener that fires keeps its record until the signal aborts or it is removed
 * by hand. A signalled add of a listener already added without one adds a
 * remover the spec wouldn't (we only see our own records): aborting then
 * removes that listener. The same listener added twice with signals gets two
 * removers (no search on add: with 2,000 listeners on one element the searches
 * made Chromium 66 57% slower than the same teardown by hand);
 * removing it by hand takes one off, the other waits for its signal.
 */
const EventTargetConstructor = scope.EventTarget;
// Node has an EventTarget, but its global isn't one (and its listeners take a signal anyway).
const canProbeListeners = typeof EventTargetConstructor === 'function' && scope instanceof EventTargetConstructor;
if (canProbeListeners) {
  let isSignalOptionRead = false;
  let isCaptureOptionRead = false;
  const probeOptions = {};
  Object.defineProperty(probeOptions, 'signal', {
    get: () => {
      isSignalOptionRead = true;
      return undefined;
    },
  });
  Object.defineProperty(probeOptions, 'capture', {
    get: () => {
      isCaptureOptionRead = true;
      return false;
    },
  });
  // Never called: nothing dispatches this event type. Called through the prototype, the method the fill replaces.
  const probeListener = () => undefined;
  const targetPrototype = EventTargetConstructor.prototype;
  const nativeAdd = targetPrototype.addEventListener;
  const nativeRemove = targetPrototype.removeEventListener;
  nativeAdd.call(scope, 'shim-works-probe', probeListener, probeOptions);
  nativeRemove.call(scope, 'shim-works-probe', probeListener, probeOptions);
  if (!isSignalOptionRead) {
    const SIGNALLED: any = typeof Symbol === 'function' ? Symbol('signalled') : '_signalled';
    /*
     * Every remover's handleEvent: one shared function, it reads its remover as
     * `this`. Its slot index takes it off the target's list with no search; the
     * signal has fired, so it needn't be taken off that.
     */
    const removeOnAbort = function (this: any) {
      const target = this.target;
      nativeRemove.call(target, this.type, this.listener, this.capture);
      const removers = target[SIGNALLED];
      const last = removers.pop();
      if (this.index < removers.length) {
        removers[this.index] = last;
        last.index = this.index;
      }
    };
    define(targetPrototype, 'addEventListener', function (this: any, type: any, listener: any, options?: any) {
      // The common call, (type, listener) or (type, listener, capture): straight through.
      const isOptionsObject = options !== null && typeof options === 'object';
      if (!isOptionsObject) {
        nativeAdd.call(this, type, listener, options);
        return;
      }
      const capture = !!options.capture;
      const nativeOptions = isCaptureOptionRead ? options : capture;
      const signal = options.signal;
      if (signal === undefined) {
        nativeAdd.call(this, type, listener, nativeOptions);
        return;
      }
      const isSignal = signal !== null && typeof signal === 'object' && typeof signal.addEventListener === 'function';
      if (!isSignal) {
        throw new TypeError(
          "Failed to execute 'addEventListener' on 'EventTarget': Failed to read the 'signal' property from " +
            "'AddEventListenerOptions': Failed to convert value to 'AbortSignal'.",
        );
      }
      const hasListener = listener !== null && listener !== undefined;
      if (signal.aborted || !hasListener) {
        return;
      }
      nativeAdd.call(this, type, listener, nativeOptions);
      let removers = this[SIGNALLED];
      if (removers === undefined) {
        removers = [];
        this[SIGNALLED] = removers;
      }
      // Fields always in this order: one hidden class for every remover.
      const remover = {
        handleEvent: removeOnAbort,
        target: this,
        type: type,
        listener: listener,
        capture: capture,
        signal: signal,
        index: removers.length,
      };
      removers.push(remover);
      signal.addEventListener('abort', remover);
    });
    define(targetPrototype, 'removeEventListener', function (this: any, type: any, listener: any, options?: any) {
      const isOptionsObject = options !== null && typeof options === 'object';
      let capture = !!options;
      let nativeOptions = options;
      if (isOptionsObject) {
        capture = !!options.capture;
        if (!isCaptureOptionRead) {
          nativeOptions = capture;
        }
      }
      // Native first: a bad `this` throws the engine's own error.
      nativeRemove.call(this, type, listener, nativeOptions);
      const removers = this[SIGNALLED];
      if (removers === undefined) {
        return;
      }
      for (let i = 0; i < removers.length; i++) {
        const remover = removers[i];
        const isSame = remover.type === type && remover.listener === listener && remover.capture === capture;
        if (isSame) {
          remover.signal.removeEventListener('abort', remover);
          const last = removers.pop();
          if (i < removers.length) {
            removers[i] = last;
            last.index = i;
          }
          return;
        }
      }
    });
  }
}

export { AbortController, AbortSignal };
