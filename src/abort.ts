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
 */

/*
 * Internal state under Symbol keys where the engine has Symbol (Chrome 38+,
 * Safari 9+), so Object.keys() and JSON.stringify() see nothing, as native.
 * Plain names on Safari 7.1/8. A Symbol key is a plain property to V8: no
 * defineProperty per field, no WeakMap.
 */
const key = (name: string): any => (typeof Symbol === 'function' ? Symbol(name) : '_' + name);
const REASON = key('reason');
const LISTENERS = key('listeners');
const ONABORT = key('onabort');
const DEPENDENTS = key('dependents');
const SOURCES = key('sources');
const SIGNAL = key('signal');

const CAPTURE = 1;
const ONCE = 2;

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

const setTarget = (event: any, target: any): void => {
  Object.defineProperty(event, 'target', { value: target, configurable: true });
  Object.defineProperty(event, 'currentTarget', { value: target, configurable: true });
  Object.defineProperty(event, 'srcElement', { value: target, configurable: true });
  Object.defineProperty(event, 'eventPhase', { value: 2, configurable: true });
};

let canRetargetEvent = false;
try {
  const probe: any = new Event('abort');
  const target = {};
  setTarget(probe, target);
  canRetargetEvent = probe.target === target && probe.currentTarget === target;
} catch (e) {
  canRetargetEvent = false;
}

/** DOMException where constructible, else an Error with the same name and code. */
export const makeError = (message: string, name: string): any => {
  if (canConstructDOMException) {
    return new DOMException(message, name);
  }
  const error: any = new Error(message);
  error.name = name;
  error.code = name === 'AbortError' ? 20 : name === 'TimeoutError' ? 23 : 0;
  return error;
};

/*
 * Where a real Event can't be retargeted: an object shaped like one, on
 * Event.prototype so `instanceof Event` holds. Per-event fields only; the
 * constants live on the prototype.
 */
function PlainEvent(this: any, type: string, target: any) {
  this.type = type;
  this.target = target;
  this.currentTarget = target;
  this.srcElement = target;
  this.timeStamp = Date.now();
  this._stopped = false;
}
/*
 * On Event.prototype only where its attributes aren't getters there (old
 * engines keep them on the instance): assigning `target` through a getter-only
 * accessor throws in strict code.
 */
const eventPrototypeHasGetters =
  typeof Event === 'function' && Object.getOwnPropertyDescriptor(Event.prototype, 'target') !== undefined;
const plainEventPrototype: any = (PlainEvent.prototype =
  typeof Event === 'function' && !eventPrototypeHasGetters ? Object.create(Event.prototype) : {});
// defineProperty, not assignment: Event.prototype has getter-only accessors for these on newer engines.
const plainConstants: any = {
  constructor: PlainEvent,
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
    this._stopped = true;
  },
  composedPath: function (this: any) {
    return [this.currentTarget];
  },
};
for (const name in plainConstants) {
  Object.defineProperty(plainEventPrototype, name, { value: plainConstants[name], writable: true, configurable: true });
}

const makeAbortEvent = (target: any): any => {
  if (!canRetargetEvent) {
    return new (PlainEvent as any)('abort', target);
  }
  const event = new Event('abort');
  setTarget(event, target);
  return event;
};

/*
 * The listener list never shrinks: entries sit from 0 up, and the first
 * undefined type marks the end. Shrinking `length` lets V8 trim the backing
 * store, and the next add regrows it: a fresh copy each time a long-lived
 * signal (a page-wide one passed to every fetch) gains and loses listeners.
 * splice() is out too: it returns an array of what it removed.
 */
const removeEntry = (list: any[], at: number): void => {
  let i = at + 3;
  for (; i < list.length && list[i] !== undefined; i++) {
    list[i - 3] = list[i];
  }
  list[i - 3] = undefined;
  list[i - 2] = undefined;
  list[i - 1] = undefined;
};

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
 */
const abortSignal = (signal: any, reason: any): void => {
  if (signal[REASON] !== undefined) {
    return;
  }
  signal[REASON] = reason === undefined ? makeError('signal is aborted without reason', 'AbortError') : reason;
  const dependents = signal[DEPENDENTS];
  let fire: any[] | null = null;
  if (dependents !== null) {
    signal[DEPENDENTS] = null;
    for (let i = 0; i < dependents.length; i++) {
      const dependent = dependents[i];
      if (dependent !== null && dependent[REASON] === undefined) {
        dependent[REASON] = signal[REASON];
        release(dependent);
        if (fire === null) {
          fire = [];
        }
        fire.push(dependent);
      }
    }
  }
  release(signal);
  signal.dispatchEvent(makeAbortEvent(signal));
  if (fire !== null) {
    for (let i = 0; i < fire.length; i++) {
      fire[i].dispatchEvent(makeAbortEvent(fire[i]));
    }
  }
};

/**
 * An aborted any() signal leaves its sources' dependent lists, so a long-lived
 * source (an app-wide signal paired with a timeout per request) doesn't keep
 * every finished request's signal alive.
 */
const release = (signal: any): void => {
  const sources = signal[SOURCES];
  if (sources === null) {
    return;
  }
  signal[SOURCES] = null;
  for (let i = 0; i < sources.length; i += 2) {
    const list = sources[i][DEPENDENTS];
    const at = sources[i + 1];
    if (list !== null && list[at] === signal) {
      list[at] = null;
    }
  }
};

/*
 * Add `dependent` to `source`'s dependents and return its slot. A released
 * dependent leaves a null (O(1), no scan), and the list is compacted when its
 * length reaches a power of two from 16 up, so the scan is paid once per
 * doubling. Moved dependents get their slot rewritten in their SOURCES pairs.
 */
const addDependent = (source: any, dependent: any): number => {
  const list = source[DEPENDENTS];
  if (list === null) {
    source[DEPENDENTS] = [dependent];
    return 0;
  }
  const length = list.length;
  if (length >= 16 && (length & (length - 1)) === 0) {
    let write = 0;
    for (let read = 0; read < length; read++) {
      const moved = list[read];
      if (moved === null) {
        continue;
      }
      if (write !== read) {
        list[write] = moved;
        const pairs = moved[SOURCES];
        for (let k = 0; k < pairs.length; k += 2) {
          if (pairs[k] === source) {
            pairs[k + 1] = write;
          }
        }
      }
      write++;
    }
    list.length = write;
  }
  list.push(dependent);
  return list.length - 1;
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
    return this[REASON];
  },
});

/*
 * onabort, as an event handler attribute: the first non-null value adds one
 * listener (a shared trampoline) at that point in the list, so it runs in the
 * order it was set; later values swap in place.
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
    const handler = typeof value === 'function' || (typeof value === 'object' && value !== null) ? value : null;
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
    throw this[REASON];
  }
};

/* EventTarget, on the signal itself. */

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
    if (options.signal !== undefined) {
      removeOn = options.signal;
      if (removeOn.aborted) {
        return;
      }
    }
  }
  const name = '' + type;
  const list = this[LISTENERS];
  if (list === null) {
    this[LISTENERS] = [name, callback, flags];
  } else {
    let i = 0;
    for (; i < list.length && list[i] !== undefined; i += 3) {
      if (list[i] === name && list[i + 1] === callback && (list[i + 2] & CAPTURE) === (flags & CAPTURE)) {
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
  if (removeOn !== null) {
    const target = this;
    const capture = (flags & CAPTURE) !== 0;
    removeOn.addEventListener('abort', function () {
      target.removeEventListener(name, callback, capture);
    });
  }
};

signalPrototype.removeEventListener = function (this: any, type: any, callback: any, options?: any): void {
  const list = this[LISTENERS];
  if (list === null) {
    return;
  }
  const capture = options === true || (typeof options === 'object' && options !== null && !!options.capture) ? CAPTURE : 0;
  const name = '' + type;
  for (let i = 0; i < list.length && list[i] !== undefined; i += 3) {
    if (list[i] === name && list[i + 1] === callback && (list[i + 2] & CAPTURE) === capture) {
      removeEntry(list, i);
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
/** Call one listener. A throw is reported (rethrown on a timer, to window.onerror); the rest still run. */
const invoke = (target: any, callback: any, event: any): void => {
  try {
    if (typeof callback === 'function') {
      callback.call(target, event);
    } else if (typeof callback.handleEvent === 'function') {
      callback.handleEvent(event);
    }
  } catch (error) {
    setTimeout(function () {
      throw error;
    }, 0);
  }
};

signalPrototype.dispatchEvent = function (this: any, event: any): boolean {
  const list = this[LISTENERS];
  if (event._stopped === undefined && event.target !== this && canRetargetEvent) {
    setTarget(event, this);
  }
  if (list === null || list[0] === undefined) {
    return !event.defaultPrevented;
  }
  // One listener, the common case (fetch's): no snapshot, no wrapper.
  if (list.length === 3 || list[3] === undefined) {
    if (list[0] === event.type) {
      const callback = list[1];
      if ((list[2] & ONCE) !== 0) {
        removeEntry(list, 0);
      }
      invoke(this, callback, event);
    }
    return !event.defaultPrevented;
  }
  const snapshot = list.slice();
  const type = event.type;
  let stopped = false;
  const ownStop = event.stopImmediatePropagation;
  if (event._stopped === undefined && canRetargetEvent) {
    try {
      Object.defineProperty(event, 'stopImmediatePropagation', {
        configurable: true,
        value: function (this: any) {
          stopped = true;
          ownStop.call(this);
        },
      });
    } catch (e) {
      /* read-only on this engine: stopImmediatePropagation won't stop our listeners */
    }
  }
  for (let phase = CAPTURE; phase >= 0 && !stopped; phase--) {
    for (let i = 0; i < snapshot.length && snapshot[i] !== undefined && !stopped; i += 3) {
      if (snapshot[i] !== type || (snapshot[i + 2] & CAPTURE) !== phase) {
        continue;
      }
      const callback = snapshot[i + 1];
      let live = -1;
      for (let j = 0; j < list.length && list[j] !== undefined; j += 3) {
        if (list[j] === type && list[j + 1] === callback && list[j + 2] === snapshot[i + 2]) {
          live = j;
          break;
        }
      }
      if (live === -1) {
        continue;
      }
      if ((snapshot[i + 2] & ONCE) !== 0) {
        removeEntry(list, live);
      }
      invoke(this, callback, event);
      if (event._stopped === true) {
        stopped = true;
      }
    }
  }
  return !event.defaultPrevented;
};

/* Statics. */

(AbortSignal as any).abort = function (reason?: any): any {
  const signal = new (Signal as any)();
  signal[REASON] = reason === undefined ? makeError('signal is aborted without reason', 'AbortError') : reason;
  return signal;
};

function onTimeout(signal: any) {
  abortSignal(signal, makeError('signal timed out', 'TimeoutError'));
}

(AbortSignal as any).timeout = function (milliseconds: any): any {
  const ms = Number(milliseconds);
  if (ms !== ms || ms < 0 || ms === Infinity) {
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
 */
(AbortSignal as any).any = function (signals: any): any {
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
    const source = list[i];
    if (!(source instanceof (Signal as any))) {
      if (foreign === null) {
        foreign = [];
      }
      foreign.push(source);
      continue;
    }
    const own = source[SOURCES];
    if (own === null) {
      if (sources.indexOf(source) === -1) {
        sources.push(source, addDependent(source, result));
      }
      continue;
    }
    for (let j = 0; j < own.length; j += 2) {
      if (sources.indexOf(own[j]) === -1) {
        sources.push(own[j], addDependent(own[j], result));
      }
    }
  }
  if (foreign !== null) {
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

if (typeof Symbol === 'function' && Symbol.toStringTag) {
  Object.defineProperty(signalPrototype, Symbol.toStringTag, { value: 'AbortSignal', configurable: true });
  Object.defineProperty(controllerPrototype, Symbol.toStringTag, { value: 'AbortController', configurable: true });
}
