/**
 * addEventListener(type, listener, { signal }) where the engine ignores the
 * option (Chrome < 90), faked by stripping `signal` before the native call.
 * `withOptions: false` fakes Chrome < 49, where any options object means capture.
 */
const win: any = window;
const proto = EventTarget.prototype as any;

const engineWithoutSignalOption = async (tag: string, withOptions: boolean, run: () => void): Promise<void> => {
  const add = Object.getOwnPropertyDescriptor(proto, 'addEventListener')!;
  const remove = Object.getOwnPropertyDescriptor(proto, 'removeEventListener')!;
  const toOldOptions = (options: any): any => {
    const isObject = options !== null && typeof options === 'object';
    if (!isObject) {
      return options;
    }
    if (!withOptions) {
      return true;
    }
    return { capture: options.capture, once: options.once, passive: options.passive };
  };
  proto.addEventListener = function (type: any, listener: any, options?: any) {
    return add.value.call(this, type, listener, toOldOptions(options));
  };
  proto.removeEventListener = function (type: any, listener: any, options?: any) {
    return remove.value.call(this, type, listener, toOldOptions(options));
  };
  try {
    await import(/* @vite-ignore */ '../src/index.ts?' + tag);
    run();
  } finally {
    Object.defineProperty(proto, 'addEventListener', add);
    Object.defineProperty(proto, 'removeEventListener', remove);
  }
};

const fire = (target: EventTarget, type: string): void => {
  target.dispatchEvent(new Event(type));
};

for (const withOptions of [true, false]) {
  const engine = withOptions ? 'Chrome 49-89' : 'Chrome 41-48';
  const tag = (name: string) => name + '-' + String(withOptions);

  describe('{ signal } on addEventListener, ' + engine, () => {
    it('takes the listener off an element when the signal aborts', async () => {
      await engineWithoutSignalOption(tag('element'), withOptions, () => {
        const el = document.createElement('div');
        const c = new win.AbortController();
        let calls = 0;
        el.addEventListener('ping', () => calls++, { signal: c.signal });
        fire(el, 'ping');
        c.abort();
        fire(el, 'ping');
        expect(calls).toBe(1);
      });
    });

    it('works on window, and on a capture listener', async () => {
      await engineWithoutSignalOption(tag('window'), withOptions, () => {
        const c = new win.AbortController();
        let calls = 0;
        const listener = () => calls++;
        window.addEventListener('ping', listener, { signal: c.signal, capture: true });
        c.abort();
        fire(window, 'ping');
        expect(calls).toBe(0);
      });
    });

    it('an already-aborted signal adds nothing', async () => {
      await engineWithoutSignalOption(tag('aborted'), withOptions, () => {
        const el = document.createElement('div');
        let calls = 0;
        el.addEventListener('ping', () => calls++, { signal: win.AbortSignal.abort() });
        fire(el, 'ping');
        expect(calls).toBe(0);
      });
    });

    it('removing by hand takes the remover off the signal', async () => {
      await engineWithoutSignalOption(tag('by-hand'), withOptions, () => {
        const el = document.createElement('div');
        const c = new win.AbortController();
        let net = 0;
        const add = c.signal.addEventListener;
        const remove = c.signal.removeEventListener;
        c.signal.addEventListener = function (...args: any[]) {
          net++;
          return add.apply(this, args);
        };
        c.signal.removeEventListener = function (...args: any[]) {
          net--;
          return remove.apply(this, args);
        };
        const listener = () => undefined;
        const other = () => undefined;
        el.addEventListener('ping', listener, { signal: c.signal });
        el.addEventListener('ping', other, { signal: c.signal });
        expect(net).toBe(2);
        el.removeEventListener('ping', listener);
        expect(net).toBe(1);
        el.removeEventListener('ping', other);
        expect(net).toBe(0);
      });
    });

    it('an options object without a signal is read as its capture flag', async () => {
      await engineWithoutSignalOption(tag('capture'), withOptions, () => {
        const el = document.createElement('div');
        let calls = 0;
        const listener = () => calls++;
        el.addEventListener('ping', listener, { passive: true });
        el.removeEventListener('ping', listener, { capture: false });
        fire(el, 'ping');
        expect(calls).toBe(0);
      });
    });

    it('aborting removes every signalled listener, whatever order they were added in', async () => {
      await engineWithoutSignalOption(tag('many'), withOptions, () => {
        const el = document.createElement('div');
        const a = new win.AbortController();
        const b = new win.AbortController();
        let calls = 0;
        for (let i = 0; i < 6; i++) {
          el.addEventListener('ping', () => calls++, { signal: i % 2 === 0 ? a.signal : b.signal });
        }
        a.abort();
        fire(el, 'ping');
        expect(calls).toBe(3);
        b.abort();
        fire(el, 'ping');
        expect(calls).toBe(3);
      });
    });

    it('a native AbortSignal takes { signal } too', async () => {
      await engineWithoutSignalOption(tag('signal-target'), withOptions, () => {
        const target = new win.AbortController();
        const remover = new win.AbortController();
        let calls = 0;
        target.signal.addEventListener('abort', () => calls++, { signal: remover.signal });
        remover.abort();
        target.abort();
        expect(calls).toBe(0);
      });
    });

    it('a signal that is not an AbortSignal throws a TypeError', async () => {
      await engineWithoutSignalOption(tag('bad-signal'), withOptions, () => {
        const el = document.createElement('div');
        expect(() => el.addEventListener('ping', () => undefined, { signal: null } as any)).toThrow(TypeError);
      });
    });
  });
}

describe('{ signal } on addEventListener, an engine that has it', () => {
  it('is left as the engine made it', async () => {
    const add = proto.addEventListener;
    await import('../src/index?listener-native');
    expect(proto.addEventListener).toBe(add);
  });
});
