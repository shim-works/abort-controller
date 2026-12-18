import { AbortController as Ours } from '../src/ponyfill';

const win = window as any;

describe('install', () => {
  it('leaves a native AbortController alone and adds only missing statics', async () => {
    const NativeController = win.AbortController;
    const NativeSignal = win.AbortSignal;
    const any = NativeSignal.any;
    delete NativeSignal.any;
    try {
      await import('../src/index?native');
      expect(win.AbortController).toBe(NativeController);
      expect(win.AbortSignal).toBe(NativeSignal);
      expect(typeof NativeSignal.any).toBe('function');
      const c = new NativeController();
      const s = NativeSignal.any([c.signal]);
      c.abort('why');
      expect(s.aborted).toBe(true);
      expect(s.reason).toBe('why');
    } finally {
      NativeSignal.any = any;
    }
  });

  it('installs both classes where there are none', async () => {
    const saved = [win.AbortController, win.AbortSignal];
    delete win.AbortController;
    delete win.AbortSignal;
    try {
      await import('../src/index?missing');
      expect(typeof win.AbortController).toBe('function');
      expect(new win.AbortController()).toBeInstanceOf(win.AbortController);
      expect(win.AbortController).not.toBe(saved[0]);
      expect(new win.AbortController().constructor === Ours || win.AbortController.name === 'AbortController').toBe(true);
    } finally {
      win.AbortController = saved[0];
      win.AbortSignal = saved[1];
    }
  });

  it('installs on self in a Web Worker', async () => {
    const worker = new Worker(new URL('./abort-worker.ts', import.meta.url), { type: 'module' });
    const result: any = await new Promise((resolve) => {
      worker.onmessage = (e) => resolve(e.data);
      worker.onerror = (e) => resolve({ error: e.message });
    });
    worker.terminate();
    expect(result).toEqual({ installed: true, fired: 1, reason: 'why' });
  });

  it('adds reason to a native AbortController without one (Chrome 66-97)', async () => {
    const proto = win.AbortSignal.prototype;
    const reason = Object.getOwnPropertyDescriptor(proto, 'reason');
    const abort = win.AbortController.prototype.abort;
    const NativeRequest = win.Request;
    const clone = NativeRequest.prototype.clone;
    delete proto.reason;
    try {
      await import('../src/index?no-reason');
      const c = new win.AbortController();
      let seen: any = null;
      c.signal.addEventListener('abort', () => (seen = c.signal.reason));
      c.abort('why');
      expect(seen).toBe('why');
      const d = new win.AbortController();
      d.abort();
      expect(d.signal.reason.name).toBe('AbortError');
    } finally {
      Object.defineProperty(proto, 'reason', reason!);
      win.AbortController.prototype.abort = abort;
      win.Request = NativeRequest;
      NativeRequest.prototype.clone = clone;
    }
  });

  it('a Request signal reads the reason of the signal it follows (Chrome 66-97)', async () => {
    const proto = win.AbortSignal.prototype;
    const reason = Object.getOwnPropertyDescriptor(proto, 'reason');
    const abort = win.AbortController.prototype.abort;
    const NativeRequest = win.Request;
    const clone = NativeRequest.prototype.clone;
    delete proto.reason;
    try {
      await import('../src/index?no-reason-request');
      const c = new win.AbortController();
      const request = new win.Request(location.href, { signal: c.signal });
      const copy = request.clone();
      const rewrapped = new win.Request(request);
      expect(request instanceof NativeRequest).toBe(true);
      c.abort('why');
      expect(request.signal.aborted).toBe(true);
      expect(request.signal.reason).toBe('why');
      expect(copy.signal.reason).toBe('why');
      expect(rewrapped.signal.reason).toBe('why');
      const d = new win.AbortController();
      const plain = new win.Request(location.href, { signal: d.signal });
      d.abort();
      expect(plain.signal.reason.name).toBe('AbortError');
    } finally {
      Object.defineProperty(proto, 'reason', reason!);
      win.AbortController.prototype.abort = abort;
      win.Request = NativeRequest;
      NativeRequest.prototype.clone = clone;
    }
  });

  it("the engine's fetch rejects with the signal's reason (Chrome 66-97)", async () => {
    const proto = win.AbortSignal.prototype;
    const reason = Object.getOwnPropertyDescriptor(proto, 'reason');
    const abort = win.AbortController.prototype.abort;
    const NativeRequest = win.Request;
    const clone = NativeRequest.prototype.clone;
    const nativeFetch = win.fetch;
    const nativeTimeout = win.AbortSignal.timeout;
    // Chrome 66-97 has no AbortSignal.timeout: the fill's own is the one in use there.
    delete win.AbortSignal.timeout;
    // Chrome 66-97's fetch: aborting rejects with its own AbortError.
    win.fetch = (input: any, init?: any) =>
      new Promise((resolve, reject) => {
        const signal = (init && init.signal) || (input && input.signal);
        if (!signal) {
          resolve('done');
          return;
        }
        const fail = () => reject(new DOMException('The user aborted a request.', 'AbortError'));
        if (signal.aborted) {
          fail();
          return;
        }
        signal.addEventListener('abort', fail);
        setTimeout(() => resolve('done'), 50);
      });
    delete proto.reason;
    try {
      await import('../src/index?no-reason-fetch');
      const c = new win.AbortController();
      const pending = win.fetch('/x', { signal: c.signal });
      c.abort('why');
      await expect(pending).rejects.toBe('why');
      const timedOut = await win.fetch('/x', { signal: win.AbortSignal.timeout(1) }).catch((e: any) => e);
      expect(timedOut.name).toBe('TimeoutError');
      const d = new win.AbortController();
      const fromRequest = win.fetch(new win.Request(location.href, { signal: d.signal }));
      d.abort('request');
      await expect(fromRequest).rejects.toBe('request');
      await expect(win.fetch('/x')).resolves.toBe('done');
      await expect(win.fetch('/x', { signal: new win.AbortController().signal })).resolves.toBe('done');
    } finally {
      Object.defineProperty(proto, 'reason', reason!);
      win.AbortController.prototype.abort = abort;
      win.Request = NativeRequest;
      NativeRequest.prototype.clone = clone;
      win.fetch = nativeFetch;
      win.AbortSignal.timeout = nativeTimeout;
    }
  });

  it('native any() fill takes a Set', async () => {
    const any = win.AbortSignal.any;
    delete win.AbortSignal.any;
    try {
      await import('../src/index?set');
      const c = new win.AbortController();
      const s = win.AbortSignal.any(new Set([c.signal]));
      c.abort('why');
      expect(s.reason).toBe('why');
    } finally {
      win.AbortSignal.any = any;
    }
  });

  it('leaves another AbortController polyfill in place', async () => {
    const saved = [win.AbortController, win.AbortSignal];
    function Theirs(this: any) {
      this.signal = { aborted: false };
    }
    win.AbortController = Theirs;
    win.AbortSignal = function TheirSignal() {};
    try {
      await import('../src/index?theirs');
      expect(win.AbortController).toBe(Theirs);
    } finally {
      win.AbortController = saved[0];
      win.AbortSignal = saved[1];
    }
  });
});
