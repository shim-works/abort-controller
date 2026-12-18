/**
 * Chrome 42–65 / Safari 10.1–12.0: a native fetch, no AbortController. Faked
 * here by removing the native AbortController and Request's signal; the
 * native fetch stays.
 */
const win: any = window;

const engineWithFetchOnly = async (tag: string, run: () => Promise<void>, fetchOverride?: any): Promise<void> => {
  const saved = [win.AbortController, win.AbortSignal, win.fetch, win.Request];
  const signalGetter = Object.getOwnPropertyDescriptor(win.Request.prototype, 'signal');
  const clone = win.Request.prototype.clone;
  delete win.AbortController;
  delete win.AbortSignal;
  delete win.Request.prototype.signal;
  if (fetchOverride) {
    win.fetch = fetchOverride;
  }
  try {
    await import(/* @vite-ignore */ '../src/index.ts?' + tag);
    await run();
  } finally {
    [win.AbortController, win.AbortSignal, win.fetch, win.Request] = saved;
    Object.defineProperty(saved[3].prototype, 'signal', signalGetter!);
    saved[3].prototype.clone = clone;
  }
};

describe('native fetch without AbortController', () => {
  it('aborting rejects the fetch with the reason', async () => {
    await engineWithFetchOnly('abort', async () => {
      const c = new win.AbortController();
      const pending = win.fetch(location.href, { signal: c.signal });
      c.abort('why');
      await expect(pending).rejects.toBe('why');
    });
  });

  it('an already-aborted signal rejects without a request', async () => {
    await engineWithFetchOnly('already', async () => {
      const c = new win.AbortController();
      c.abort();
      const error = await win.fetch(location.href, { signal: c.signal }).catch((e: any) => e);
      expect(error.name).toBe('AbortError');
    });
  });

  it('fetch with a signal that never aborts resolves, and lets go of the listener', async () => {
    await engineWithFetchOnly('resolve', async () => {
      const c = new win.AbortController();
      let added = 0;
      const add = c.signal.addEventListener;
      const remove = c.signal.removeEventListener;
      c.signal.addEventListener = function (...args: any[]) { added++; return add.apply(this, args); };
      c.signal.removeEventListener = function (...args: any[]) { added--; return remove.apply(this, args); };
      const response = await win.fetch(location.href, { signal: c.signal, method: 'GET' });
      expect(response.ok).toBe(true);
      expect(added).toBe(0);
    });
  });

  it('Request keeps the signal, and fetch(request) honours it', async () => {
    await engineWithFetchOnly('request', async () => {
      const c = new win.AbortController();
      const request = new win.Request(location.href, { signal: c.signal });
      expect(request.signal).toBe(c.signal);
      expect(request instanceof win.Request).toBe(true);
      const pending = win.fetch(request);
      c.abort('why');
      await expect(pending).rejects.toBe('why');
    });
  });

  it('fetch(request.clone()) honours the signal', async () => {
    await engineWithFetchOnly('clone', async () => {
      const c = new win.AbortController();
      const copy = new win.Request(location.href, { signal: c.signal }).clone();
      expect(copy.signal).toBe(c.signal);
      const pending = win.fetch(copy);
      c.abort('why');
      await expect(pending).rejects.toBe('why');
    });
  });

  it('a Request made without a signal still has one', async () => {
    await engineWithFetchOnly('default-signal', async () => {
      const request = new win.Request(location.href);
      expect(request.signal.aborted).toBe(false);
      expect(new win.Request(location.href, { signal: null }).signal.aborted).toBe(false);
      const response = await win.fetch(request);
      expect(response.ok).toBe(true);
    });
  });

  it('a fetch polyfill (handles signals itself) is not wrapped', async () => {
    const theirs: any = () => Promise.resolve('theirs');
    theirs.polyfill = true;
    await engineWithFetchOnly('polyfill', async () => {
      expect(win.fetch).toBe(theirs);
    }, theirs);
  });
});
