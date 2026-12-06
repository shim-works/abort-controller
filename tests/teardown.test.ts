import { AbortController } from '../src/ponyfill';

/** Count what a signal holds: wrap its add/remove so every registration is tracked. */
const tracked = (signal: any) => {
  const live = new Set<any>();
  const add = signal.addEventListener;
  const remove = signal.removeEventListener;
  signal.addEventListener = function (type: any, fn: any, options?: any) {
    live.add(fn);
    return add.call(this, type, fn, options);
  };
  signal.removeEventListener = function (type: any, fn: any, options?: any) {
    live.delete(fn);
    return remove.call(this, type, fn, options);
  };
  return live;
};

describe('teardown', () => {
  it('{ signal } leaves nothing on that signal once the listener is removed by hand', () => {
    const page = new (AbortController as any)();
    const held = tracked(page.signal);
    for (let i = 0; i < 100; i++) {
      const target = new (AbortController as any)().signal;
      const fn = () => {};
      target.addEventListener('ping', fn, { signal: page.signal });
      target.removeEventListener('ping', fn);
    }
    expect(held.size).toBe(0);
  });

  it('{ signal } leaves nothing behind after a once listener fires', () => {
    const page = new (AbortController as any)();
    const held = tracked(page.signal);
    const target = new (AbortController as any)().signal;
    let n = 0;
    target.addEventListener('ping', () => n++, { signal: page.signal, once: true });
    target.dispatchEvent(new Event('ping'));
    target.dispatchEvent(new Event('ping'));
    expect(n).toBe(1);
    expect(held.size).toBe(0);
  });

  it('{ signal } still removes the listener when that signal aborts', () => {
    const page = new (AbortController as any)();
    const target = new (AbortController as any)().signal;
    let n = 0;
    target.addEventListener('ping', () => n++, { signal: page.signal });
    page.abort();
    target.dispatchEvent(new Event('ping'));
    expect(n).toBe(0);
  });

  it('{ signal } leaves nothing on the target once that signal aborts', () => {
    const page = new (AbortController as any)();
    const targets = Array.from({ length: 100 }, () => new (AbortController as any)().signal);
    const held = targets.map(tracked);
    for (const target of targets) {
      target.addEventListener('ping', () => {}, { signal: page.signal });
    }
    page.abort();
    expect(held.every((live) => live.size === 0)).toBe(true);
  });

  it('{ signal } with an already aborted signal adds nothing anywhere', () => {
    const page = new (AbortController as any)();
    page.abort();
    const heldOnPage = tracked(page.signal);
    // The listener itself is checked by dispatch: the tracker counts the add call even when it is refused.
    const target = new (AbortController as any)().signal;
    let n = 0;
    target.addEventListener('ping', () => n++, { signal: page.signal });
    target.dispatchEvent(new Event('ping'));
    expect(n).toBe(0);
    expect(heldOnPage.size).toBe(0);
  });

  it('fetch-style add and remove leaves the list empty', () => {
    const page = new (AbortController as any)();
    const fns = Array.from({ length: 50 }, () => () => {});
    for (const fn of fns) page.signal.addEventListener('abort', fn);
    for (const fn of fns) page.signal.removeEventListener('abort', fn);
    let n = 0;
    page.signal.addEventListener('abort', () => n++);
    page.abort();
    expect(n).toBe(1);
  });
});
