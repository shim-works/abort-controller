/**
 * AbortController and AbortSignal for engines without them (Chrome < 66,
 * Safari < 12.1), with AbortSignal's EventTarget side built in: Chrome 38 has
 * no constructible EventTarget to inherit from.
 *
 * The fetch philosophy: a signal that is never aborted should cost almost
 * nothing, because fetch makes one per Request.
 *   - One object per controller and one per signal, fields set in one order
 *     (one hidden class), every method on a prototype. No closures per instance.
 *   - Listeners live in one flat array, [type, callback, flags, ...], made on
 *     the first addEventListener. No record object per listener.
 *   - Aborted is `reason !== undefined`: abort() always stores a reason.
 *   - Events, errors and listener snapshots are only made when a signal aborts.
 *
 * Spackle's island rule: code is written where it runs, even when that
 * repeats it, because on old V8 a call to a shared helper (and any closure it
 * needs) costs more than the copy. No module-level helpers; the few
 * exceptions are listed, with their reasons, in scripts/check-source.mjs.
 */

/*
 * Internal state under Symbol keys where the engine has Symbol (Chrome 38+,
 * Safari 9+), so Object.keys() and JSON.stringify() see nothing, as native.
 * Plain names on Safari 7.1/8. A Symbol key is a plain property to V8: no
 * defineProperty per field, no WeakMap.
 */
const hasSymbol = typeof Symbol === 'function';
const REASON: any = hasSymbol ? Symbol('reason') : '_reason';
const LISTENERS: any = hasSymbol ? Symbol('listeners') : '_listeners';
const ONABORT: any = hasSymbol ? Symbol('onabort') : '_onabort';
const DEPENDENTS: any = hasSymbol ? Symbol('dependents') : '_dependents';
const SOURCES: any = hasSymbol ? Symbol('sources') : '_sources';
const SIGNAL: any = hasSymbol ? Symbol('signal') : '_signal';
// Only on a signal that was given { signal } listeners: [type, callback, capture, removeOn, remover, ...].
const REMOVERS: any = hasSymbol ? Symbol('removers') : '_removers';

const CAPTURE = 1;
const ONCE = 2;
// The listener was added with { signal }: removing it also takes its remover off that signal.
const HAS_REMOVER = 4;

/*
 * abort() with no reason stores this placeholder; the AbortError is made the
 * first time `reason` is read, then kept, so every read sees the same object.
 * Most aborts (a screen torn down, a request cancelled) never read it, and on
 * Chrome < 46 the error is a real Error whose stack capture is most of an
 * abort's garbage. The error's stack points at that first read, not at abort().
 */
const DEFAULT_REASON: any = {};

/*
 * What the engine can do, found out once at load: a throw per abort is costly
 * garbage on old V8 (an Error with a stack each time).
 *   - DOMException is constructible from Chrome 46 / Safari 10.
 *   - A real Event's target can be pointed at the signal on newer engines.
 *     Chrome 41 keeps event attributes on the instance and ignores
 *     defineProperty without throwing, so the probe reads the value back.
 */
let canConstructDOMException = false;
try {
  canConstructDOMException = new DOMException('', 'AbortError').name === 'AbortError';
} catch (e) {
  canConstructDOMException = false;
}

let canRetargetEvent = false;
try {
  const probe: any = new Event('abort');
  const target = {};
  Object.defineProperty(probe, 'target', { value: target, configurable: true });
  Object.defineProperty(probe, 'currentTarget', { value: target, configurable: true });
  canRetargetEvent = probe.target === target && probe.currentTarget === target;
} catch (e) {
  canRetargetEvent = false;
}

/*
 * Where a real Event can't be retargeted: an object shaped like one. Per-event
 * fields only; the constants live on the prototype.
 */
function PlainEvent(this: any, type: string, target: any) {
  this.type = type;
  this.target = target;
  this.currentTarget = target;
  this.srcElement = target;
  this.timeStamp = Date.now();
  this._isStopped = false;
}
/*
 * On Event.prototype, so `instanceof Event` holds. Newer engines keep Event's
 * attributes as getters there, and a native getter called on our object
 * throws, so every one is shadowed below by a writable data property: the
 * constructor's plain assignments then land on the instance.
 *
 * Used on every engine, not only where a real Event can't be retargeted: a
 * real Event plus four defineProperty calls per abort cost far more. Chromium
 * 45, teardown bench, 3 runs (2026-12-06): 2,515 ms to 223 ms, garbage 109 MB
 * to 39 MB.
 */
const hasEvent = typeof Event === 'function';
const plainEventPrototype: any = hasEvent ? Object.create(Event.prototype) : {};
PlainEvent.prototype = plainEventPrototype;
// defineProperty, not assignment: Event.prototype has getter-only accessors for these on newer engines.
const plainConstants: any = {
  constructor: PlainEvent,
  type: '',
  target: null,
  currentTarget: null,
  srcElement: null,
  timeStamp: 0,
  eventPhase: 2,
  bubbles: false,
  cancelable: false,
  composed: false,
  defaultPrevented: false,
  isTrusted: false,
  cancelBubble: false,
  returnValue: true,
  preventDefault: function () {},
  stopPropagation: function (this: any) {
    Object.defineProperty(this, 'cancelBubble', { value: true, writable: true, configurable: true });
  },
  stopImmediatePropagation: function (this: any) {
    this._isStopped = true;
  },
  composedPath: function (this: any) {
    return [this.currentTarget];
  },
};
for (const name in plainConstants) {
  Object.defineProperty(plainEventPrototype, name, { value: plainConstants[name], writable: true, configurable: true });
}
// Any other getter the engine has (path, scoped, ...) reads as on a fresh, undispatched event instead of throwing.
if (hasEvent) {
  const fresh: any = new Event('abort');
  const names = Object.getOwnPropertyNames(Event.prototype);
  for (let i = 0; i < names.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(Event.prototype, names[i]);
    const isUnshadowedGetter = descriptor !== undefined && descriptor.get !== undefined && !plainEventPrototype.hasOwnProperty(names[i]);
    if (isUnshadowedGetter) {
      Object.defineProperty(plainEventPrototype, names[i], { value: fresh[names[i]], writable: true, configurable: true });
    }
  }
}

/* ---------------------------------------------------------------- AbortSignal */

/** `new AbortSignal()` throws, as native: signals come from a controller or the statics. */
export function AbortSignal(this: any) {
  throw new TypeError('Illegal constructor');
}

/** The real constructor, sharing AbortSignal.prototype. Five fields, one order. */
function Signal(this: any) {
  this[REASON] = undefined;
  this[LISTENERS] = null;
  this[ONABORT] = undefined;
  this[DEPENDENTS] = null;
  this[SOURCES] = null;
}
Signal.prototype = AbortSignal.prototype;

const signalPrototype: any = AbortSignal.prototype;

/**
 * Abort steps, as the spec: set the reason, mark every dependent (from any())
 * aborted too, then fire abort on this signal, then on each dependent.
 *
 * Each aborted any() signal leaves its sources' dependent lists (a null in its
 * slot, O(1)), so a long-lived source (an app-wide signal paired with each
 * request's) doesn't keep every finished request's signal alive.
 */
const abortSignal = (signal: any, reason: any): void => {
  if (signal[REASON] !== undefined) {
    return;
  }
  signal[REASON] = reason === undefined ? DEFAULT_REASON : reason;
  const dependents = signal[DEPENDENTS];
  let fire: any[] | null = null;
  if (dependents !== null) {
    signal[DEPENDENTS] = null;
    // Every dependent shares this signal's reason object, so it is made now, not on a later read.
    const shared = signal.reason;
    for (let i = 0; i < dependents.length; i++) {
      const dependent = dependents[i];
      if (dependent !== null && dependent[REASON] === undefined) {
        dependent[REASON] = shared;
        if (fire === null) {
          fire = [];
        }
        fire.push(dependent);
      }
    }
  }
  const count = fire === null ? 1 : fire.length + 1;
  // Release this signal and every dependent from their sources, then fire: this one first.
  for (let n = 0; n < count; n++) {
    const target = n === 0 ? signal : fire![n - 1];
    const sources = target[SOURCES];
    if (sources !== null) {
      target[SOURCES] = null;
      for (let i = 0; i < sources.length; i += 2) {
        const list = sources[i][DEPENDENTS];
        const at = sources[i + 1];
        if (list !== null && list[at] === target) {
          list[at] = null;
        }
      }
    }
  }
  for (let n = 0; n < count; n++) {
    const target = n === 0 ? signal : fire![n - 1];
    target.dispatchEvent(new (PlainEvent as any)('abort', target));
  }
};

Object.defineProperty(signalPrototype, 'aborted', {
  configurable: true,
  enumerable: true,
  get: function (this: any) {
    return this[REASON] !== undefined;
  },
});

Object.defineProperty(signalPrototype, 'reason', {
  configurable: true,
  enumerable: true,
  get: function (this: any) {
    if (this[REASON] === DEFAULT_REASON) {
      if (canConstructDOMException) {
        this[REASON] = new DOMException('signal is aborted without reason', 'AbortError');
      } else {
        /*
         * No stack: capturing one is nearly all of an Error's cost, and one frame costs about the same as ten.
         * It would only point inside this getter anyway. V8 only; other engines ignore the limit.
         */
        const limit = (Error as any).stackTraceLimit;
        (Error as any).stackTraceLimit = 0;
        const error: any = new Error('signal is aborted without reason');
        (Error as any).stackTraceLimit = limit;
        error.name = 'AbortError';
        error.code = 20;
        this[REASON] = error;
      }
    }
    return this[REASON];
  },
});

/*
 * onabort, as an event handler attribute: the first non-null value adds one
 * listener (this shared trampoline) at that point in the list, so it runs in
 * the order it was set; later values swap in place.
 */
function callOnabort(this: any, event: any) {
  const handler = this[ONABORT];
  if (typeof handler === 'function') {
    handler.call(this, event);
  }
}

Object.defineProperty(signalPrototype, 'onabort', {
  configurable: true,
  enumerable: true,
  get: function (this: any) {
    return this[ONABORT] === undefined ? null : this[ONABORT];
  },
  set: function (this: any, value: any) {
    const isCallable = typeof value === 'function' || (typeof value === 'object' && value !== null);
    const handler = isCallable ? value : null;
    if (this[ONABORT] === undefined && handler !== null) {
      this.addEventListener('abort', callOnabort);
    }
    if (this[ONABORT] !== undefined || handler !== null) {
      this[ONABORT] = handler;
    }
  },
});

signalPrototype.throwIfAborted = function (this: any): void {
  if (this[REASON] !== undefined) {
    throw this.reason;
  }
};

/*
 * EventTarget, on the signal itself.
 *
 * The listener list never shrinks: entries sit from 0 up, and the first
 * undefined type marks the end. Shrinking `length` lets V8 trim the backing
 * store, and the next add regrows it: a fresh copy each time a long-lived
 * signal (a page-wide one passed to every fetch) gains and loses listeners.
 * Removing shifts the later entries down by hand: splice() returns an array of
 * what it removed.
 *
 * PERF: breaking syntax rules here: hand-written shift loops (repeated in
 * removeEventListener and dispatchEvent) instead of splice() and a shrinking
 * array. Measured: churn garbage 267 MB -> 112 MB, GC pause 117 ms -> 28 ms
 * (Chromium 41, emulator, Dec 2026; see CHANGELOG 0.1.0-alpha.0).
 */

signalPrototype.addEventListener = function (this: any, type: any, callback: any, options?: any): void {
  if (callback === null || callback === undefined) {
    return;
  }
  let flags = 0;
  let removeOn: any = null;
  if (options === true) {
    flags = CAPTURE;
  } else if (typeof options === 'object' && options !== null) {
    if (options.capture) {
      flags = CAPTURE;
    }
    if (options.once) {
      flags = flags | ONCE;
    }
    if (options.signal !== undefined && options.signal !== null) {
      removeOn = options.signal;
      if (removeOn.aborted) {
        return;
      }
      flags = flags | HAS_REMOVER;
    }
  }
  const name = '' + type;
  const list = this[LISTENERS];
  if (list === null) {
    this[LISTENERS] = [name, callback, flags];
  } else {
    let i = 0;
    for (; i < list.length && list[i] !== undefined; i += 3) {
      const isSameListener = list[i] === name && list[i + 1] === callback && (list[i + 2] & CAPTURE) === (flags & CAPTURE);
      if (isSameListener) {
        return;
      }
    }
    if (i < list.length) {
      list[i] = name;
      list[i + 1] = callback;
      list[i + 2] = flags;
    } else {
      list.push(name, callback, flags);
    }
  }
  /*
   * { signal }: a remover on that signal takes the listener off when it aborts.
   * The remover is kept here so removing the listener by hand takes it off
   * too; otherwise a long-lived signal would collect one dead remover per call.
   */
  if (removeOn !== null) {
    const target = this;
    const isCapture = (flags & CAPTURE) !== 0;
    const remover = () => {
      target.removeEventListener(name, callback, isCapture);
    };
    let removers = this[REMOVERS];
    if (removers === undefined) {
      removers = this[REMOVERS] = [];
    }
    removers.push(name, callback, flags & CAPTURE, removeOn, remover);
    removeOn.addEventListener('abort', remover);
  }
};

signalPrototype.removeEventListener = function (this: any, type: any, callback: any, options?: any): void {
  const list = this[LISTENERS];
  if (list === null) {
    return;
  }
  const isObjectOptions = typeof options === 'object' && options !== null;
  const isCapture = options === true || (isObjectOptions && !!options.capture);
  const capture = isCapture ? CAPTURE : 0;
  const name = '' + type;
  for (let at = 0; at < list.length && list[at] !== undefined; at += 3) {
    const isSameListener = list[at] === name && list[at + 1] === callback && (list[at + 2] & CAPTURE) === capture;
    if (isSameListener) {
      const flags = list[at + 2];
      let i = at + 3;
      for (; i < list.length && list[i] !== undefined; i++) {
        list[i - 3] = list[i];
      }
      list[i - 3] = undefined;
      list[i - 2] = undefined;
      list[i - 1] = undefined;
      if ((flags & HAS_REMOVER) !== 0) {
        const removers = this[REMOVERS];
        for (let r = 0; r < removers.length; r += 5) {
          const isSameRemover = removers[r] === name && removers[r + 1] === callback && removers[r + 2] === capture;
          if (isSameRemover) {
            removers[r + 3].removeEventListener('abort', removers[r + 4]);
            for (let k = r + 5; k < removers.length; k++) {
              removers[k - 5] = removers[k];
            }
            removers.length = removers.length - 5;
            break;
          }
        }
      }
      return;
    }
  }
};

/**
 * Dispatch at the target: capture listeners, then the rest, each in the order
 * added. A listener removed mid-dispatch doesn't run; one added doesn't either.
 * A throwing listener is reported (rethrown on a timer, to window.onerror) and
 * the rest still run.
 */
signalPrototype.dispatchEvent = function (this: any, event: any): boolean {
  const list = this[LISTENERS];
  // Our PlainEvent was built for this target already; a real Event may need pointing at it.
  const isPlainEvent = event._isStopped !== undefined;
  if (!isPlainEvent && event.target !== this && canRetargetEvent) {
    Object.defineProperty(event, 'target', { value: this, configurable: true });
    Object.defineProperty(event, 'currentTarget', { value: this, configurable: true });
    Object.defineProperty(event, 'srcElement', { value: this, configurable: true });
    Object.defineProperty(event, 'eventPhase', { value: 2, configurable: true });
  }
  if (list === null || list[0] === undefined) {
    return !event.defaultPrevented;
  }
  // One listener, the common case (fetch's): no snapshot, no wrapper.
  if (list.length === 3 || list[3] === undefined) {
    if (list[0] === event.type) {
      const callback = list[1];
      const flags = list[2];
      const isOnce = (flags & ONCE) !== 0;
      const hasRemover = (flags & HAS_REMOVER) !== 0;
      if (isOnce && hasRemover) {
        this.removeEventListener(list[0], callback, (flags & CAPTURE) !== 0);
      } else if (isOnce) {
        list[0] = undefined;
        list[1] = undefined;
        list[2] = undefined;
      }
      try {
        if (typeof callback === 'function') {
          callback.call(this, event);
        } else if (typeof callback.handleEvent === 'function') {
          callback.handleEvent(event);
        }
      } catch (error) {
        // Thrown again on its own task, so the other listeners still run. Passed in, not captured: Babel
        // wraps a loop body that has a closure over a catch binding in a function per iteration.
        setTimeout(
          (thrown: any) => {
            throw thrown;
          },
          0,
          error,
        );
      }
    }
    return !event.defaultPrevented;
  }
  const snapshot = list.slice();
  const type = event.type;
  let isStopped = false;
  const ownStop = event.stopImmediatePropagation;
  if (!isPlainEvent && canRetargetEvent) {
    try {
      Object.defineProperty(event, 'stopImmediatePropagation', {
        configurable: true,
        value: function (this: any) {
          isStopped = true;
          ownStop.call(this);
        },
      });
    } catch (e) {
      console.warn('@shim-works: stopImmediatePropagation is read-only here, so it will not stop other abort listeners', e);
    }
  }
  for (let phase = CAPTURE; phase >= 0 && !isStopped; phase--) {
    for (let i = 0; i < snapshot.length && snapshot[i] !== undefined && !isStopped; i += 3) {
      const flags = snapshot[i + 2];
      const isOtherType = snapshot[i] !== type;
      const isOtherPhase = (flags & CAPTURE) !== phase;
      if (isOtherType || isOtherPhase) {
        continue;
      }
      const callback = snapshot[i + 1];
      // Still listening? A listener removed by an earlier one in this dispatch doesn't run.
      let live = -1;
      for (let j = 0; j < list.length && list[j] !== undefined; j += 3) {
        const isSameListener = list[j] === type && list[j + 1] === callback && list[j + 2] === flags;
        if (isSameListener) {
          live = j;
          break;
        }
      }
      if (live === -1) {
        continue;
      }
      const isOnce = (flags & ONCE) !== 0;
      const hasRemover = (flags & HAS_REMOVER) !== 0;
      if (isOnce && hasRemover) {
        this.removeEventListener(type, callback, (flags & CAPTURE) !== 0);
      } else if (isOnce) {
        let k = live + 3;
        for (; k < list.length && list[k] !== undefined; k++) {
          list[k - 3] = list[k];
        }
        list[k - 3] = undefined;
        list[k - 2] = undefined;
        list[k - 1] = undefined;
      }
      try {
        if (typeof callback === 'function') {
          callback.call(this, event);
        } else if (typeof callback.handleEvent === 'function') {
          callback.handleEvent(event);
        }
      } catch (error) {
        // As above: passed in, not captured.
        setTimeout(
          (thrown: any) => {
            throw thrown;
          },
          0,
          error,
        );
      }
      if (event._isStopped === true) {
        isStopped = true;
      }
    }
  }
  return !event.defaultPrevented;
};

/* Statics. */

(AbortSignal as any).abort = (reason?: any): any => {
  const signal = new (Signal as any)();
  signal[REASON] = reason === undefined ? DEFAULT_REASON : reason;
  return signal;
};

/** The shared timer callback: one function for every timeout(), no closure each. */
const onTimeout = (signal: any): void => {
  if (canConstructDOMException) {
    abortSignal(signal, new DOMException('signal timed out', 'TimeoutError'));
    return;
  }
  const error: any = new Error('signal timed out');
  error.name = 'TimeoutError';
  error.code = 23;
  abortSignal(signal, error);
};

(AbortSignal as any).timeout = (milliseconds: any): any => {
  const ms = Number(milliseconds);
  const isOutOfRange = isNaN(ms) || ms < 0 || ms === Infinity;
  if (isOutOfRange) {
    throw new TypeError("Failed to execute 'timeout' on 'AbortSignal': Value is outside the 'unsigned long long' value range.");
  }
  const signal = new (Signal as any)();
  setTimeout(onTimeout, ms, signal);
  return signal;
};

/**
 * any(signals): aborted now if a source is, else a dependent of every source.
 * A source made by any() contributes its own sources, as the spec. Signals
 * from another implementation (a native one) are followed with a listener.
 *
 * The result sits in each source's dependents list. A released dependent
 * leaves a null, and a list is compacted when its length reaches a power of
 * two from 16 up, so the scan is paid once per doubling; moved dependents get
 * their slot rewritten in their own [source, slot, ...] pairs.
 */
(AbortSignal as any).any = (signals: any): any => {
  // Any iterable, as the spec says: an array, a Set, a generator.
  const list: any[] = [];
  const isMissing = signals === null || signals === undefined;
  const isArrayLike = !isMissing && typeof signals.length === 'number';
  if (isArrayLike) {
    for (let i = 0; i < signals.length; i++) {
      list.push(signals[i]);
    }
  } else {
    const isIterable = !isMissing && hasSymbol && typeof signals[Symbol.iterator] === 'function';
    if (!isIterable) {
      throw new TypeError("Failed to execute 'any' on 'AbortSignal': The provided value cannot be converted to a sequence.");
    }
    const iterator = signals[Symbol.iterator]();
    for (let step = iterator.next(); !step.done; step = iterator.next()) {
      list.push(step.value);
    }
  }
  const result = new (Signal as any)();
  for (let i = 0; i < list.length; i++) {
    if (list[i].aborted) {
      result[REASON] = list[i].reason;
      return result;
    }
  }
  // [source, slot, source, slot, ...]: the slot is where this result sits in that source's dependents.
  const sources: any[] = [];
  result[SOURCES] = sources;
  let foreign: any[] | null = null;
  for (let i = 0; i < list.length; i++) {
    const given = list[i];
    if (!(given instanceof (Signal as any))) {
      if (foreign === null) {
        foreign = [];
      }
      foreign.push(given);
      continue;
    }
    const own = given[SOURCES];
    const count = own === null ? 1 : own.length / 2;
    for (let j = 0; j < count; j++) {
      const source = own === null ? given : own[j * 2];
      if (sources.indexOf(source) !== -1) {
        continue;
      }
      const dependents = source[DEPENDENTS];
      if (dependents === null) {
        source[DEPENDENTS] = [result];
        sources.push(source, 0);
        continue;
      }
      const length = dependents.length;
      const isPowerOfTwo = (length & (length - 1)) === 0;
      if (length >= 16 && isPowerOfTwo) {
        let write = 0;
        for (let read = 0; read < length; read++) {
          const moved = dependents[read];
          if (moved === null) {
            continue;
          }
          if (write !== read) {
            dependents[write] = moved;
            const pairs = moved[SOURCES];
            for (let k = 0; k < pairs.length; k += 2) {
              if (pairs[k] === source) {
                pairs[k + 1] = write;
              }
            }
          }
          write++;
        }
        dependents.length = write;
      }
      dependents.push(result);
      sources.push(source, dependents.length - 1);
    }
  }
  if (foreign !== null) {
    // A classic function: it reads the aborting signal as `this`.
    const follow = function (this: any) {
      for (let i = 0; i < foreign!.length; i++) {
        foreign![i].removeEventListener('abort', follow);
      }
      abortSignal(result, this.reason);
    };
    for (let i = 0; i < foreign.length; i++) {
      foreign[i].addEventListener('abort', follow);
    }
  }
  return result;
};

/* ------------------------------------------------------------ AbortController */

export function AbortController(this: any) {
  this[SIGNAL] = new (Signal as any)();
}

const controllerPrototype: any = AbortController.prototype;

Object.defineProperty(controllerPrototype, 'signal', {
  configurable: true,
  enumerable: true,
  get: function (this: any) {
    return this[SIGNAL];
  },
});

controllerPrototype.abort = function (this: any, reason?: any): void {
  abortSignal(this[SIGNAL], reason);
};

if (hasSymbol && Symbol.toStringTag) {
  Object.defineProperty(signalPrototype, Symbol.toStringTag, { value: 'AbortSignal', configurable: true });
  Object.defineProperty(controllerPrototype, Symbol.toStringTag, { value: 'AbortController', configurable: true });
}
