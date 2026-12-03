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

/**
 * DOMException where the engine can construct one (Chrome 46+, Safari 10+),
 * else an Error with the same name, as fetch polyfills reject with. Only runs
 * when a signal aborts or times out, so the try is off the hot path.
 */
export const makeError = (message: string, name: string): any => {
  try {
    return new DOMException(message, name);
  } catch (e) {
    const error: any = new Error(message);
    error.name = name;
    error.code = name === 'AbortError' ? 20 : name === 'TimeoutError' ? 23 : 0;
    return error;
  }
};

/*
 * The event a listener receives. A real Event where the engine lets us point
 * its target at the signal; else an object shaped like one, on Event.prototype
 * so `instanceof Event` still holds. Old Chrome kept DOM attributes on the
 * instance, non-configurable, so defineProperty can throw there.
 */
const setTarget = (event: any, target: any): boolean => {
  try {
    Object.defineProperty(event, 'target', { value: target, configurable: true });
    Object.defineProperty(event, 'currentTarget', { value: target, configurable: true });
    Object.defineProperty(event, 'srcElement', { value: target, configurable: true });
    Object.defineProperty(event, 'eventPhase', { value: 2, configurable: true });
    return true;
  } catch (e) {
    return false;
  }
};

function PlainEvent(this: any, type: string, target: any) {
  this.type = type;
  this.target = target;
  this.currentTarget = target;
  this.srcElement = target;
  this.eventPhase = 2;
  this.bubbles = false;
  this.cancelable = false;
  this.composed = false;
  this.defaultPrevented = false;
  this.isTrusted = false;
  this.cancelBubble = false;
  this.returnValue = true;
  this.timeStamp = new Date().getTime();
  this._stopped = false;
}
PlainEvent.prototype = typeof Event === 'function' ? Object.create(Event.prototype) : {};
PlainEvent.prototype.constructor = PlainEvent;
PlainEvent.prototype.preventDefault = function () {};
PlainEvent.prototype.stopPropagation = function (this: any) {
  this.cancelBubble = true;
};
PlainEvent.prototype.stopImmediatePropagation = function (this: any) {
  this._stopped = true;
};
PlainEvent.prototype.composedPath = function (this: any) {
  return [this.currentTarget];
};

const makeAbortEvent = (target: any): any => {
  let event: any = null;
  try {
    event = new Event('abort');
  } catch (e) {
    event = typeof document !== 'undefined' && document.createEvent ? document.createEvent('Event') : null;
    if (event !== null) {
      event.initEvent('abort', false, false);
    }
  }
  if (event !== null && setTarget(event, target)) {
    return event;
  }
  return new (PlainEvent as any)('abort', target);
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
      if (dependent[REASON] === undefined) {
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
  for (let i = 0; i < sources.length; i++) {
    const list = sources[i][DEPENDENTS];
    if (list !== null) {
      const at = list.indexOf(signal);
      if (at !== -1) {
        list.splice(at, 1);
      }
    }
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
  let list = this[LISTENERS];
  if (list === null) {
    list = this[LISTENERS] = [];
  }
  for (let i = 0; i < list.length; i += 3) {
    if (list[i] === name && list[i + 1] === callback && (list[i + 2] & CAPTURE) === (flags & CAPTURE)) {
      return;
    }
  }
  list.push(name, callback, flags);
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
  for (let i = 0; i < list.length; i += 3) {
    if (list[i] === name && list[i + 1] === callback && (list[i + 2] & CAPTURE) === capture) {
      list.splice(i, 3);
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
  if (event._stopped === undefined && event.target !== this) {
    setTarget(event, this);
  }
  if (list === null || list.length === 0) {
    return !event.defaultPrevented;
  }
  const snapshot = list.slice();
  const type = event.type;
  let stopped = false;
  const ownStop = event.stopImmediatePropagation;
  if (event._stopped === undefined) {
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
    for (let i = 0; i < snapshot.length && !stopped; i += 3) {
      if (snapshot[i] !== type || (snapshot[i + 2] & CAPTURE) !== phase) {
        continue;
      }
      const callback = snapshot[i + 1];
      let live = -1;
      for (let j = 0; j < list.length; j += 3) {
        if (list[j] === type && list[j + 1] === callback && list[j + 2] === snapshot[i + 2]) {
          live = j;
          break;
        }
      }
      if (live === -1) {
        continue;
      }
      if ((snapshot[i + 2] & ONCE) !== 0) {
        list.splice(live, 3);
      }
      try {
        if (typeof callback === 'function') {
          callback.call(this, event);
        } else if (typeof callback.handleEvent === 'function') {
          callback.handleEvent(event);
        }
      } catch (error) {
        setTimeout(function () {
          throw error;
        }, 0);
      }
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
  const sources: any[] = [];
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
    const own = source[SOURCES] !== null ? source[SOURCES] : [source];
    for (let j = 0; j < own.length; j++) {
      if (sources.indexOf(own[j]) === -1) {
        sources.push(own[j]);
        if (own[j][DEPENDENTS] === null) {
          own[j][DEPENDENTS] = [];
        }
        own[j][DEPENDENTS].push(result);
      }
    }
  }
  result[SOURCES] = sources;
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
