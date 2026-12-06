import { AbortController, AbortSignal } from '../src/ponyfill';

const AS = AbortSignal as any;

describe('default reason, made on first read', () => {
  it('is an AbortError, and the same object on every read', () => {
    const c = new (AbortController as any)();
    c.abort();
    const first = c.signal.reason;
    expect(first.name).toBe('AbortError');
    expect(c.signal.reason).toBe(first);
  });

  it('is what throwIfAborted throws', () => {
    const c = new (AbortController as any)();
    c.abort();
    let thrown: any;
    try {
      c.signal.throwIfAborted();
    } catch (e) {
      // The throw is the behaviour under test.
      thrown = e;
    }
    expect(thrown).toBe(c.signal.reason);
  });

  it('is shared with every any() dependent', () => {
    const c = new (AbortController as any)();
    const a = AS.any([c.signal]);
    const b = AS.any([c.signal]);
    c.abort();
    expect(a.reason).toBe(c.signal.reason);
    expect(b.reason).toBe(c.signal.reason);
  });

  it('is shared by any() of an already aborted signal', () => {
    const c = new (AbortController as any)();
    c.abort();
    expect(AS.any([c.signal]).reason).toBe(c.signal.reason);
  });

  it('works for AbortSignal.abort()', () => {
    const s = AS.abort();
    expect(s.aborted).toBe(true);
    expect(s.reason.name).toBe('AbortError');
    expect(s.reason).toBe(s.reason);
  });

  it('is aborted before the reason is ever read', () => {
    const c = new (AbortController as any)();
    let seen: any = null;
    c.signal.addEventListener('abort', () => (seen = c.signal.aborted));
    c.abort();
    expect(seen).toBe(true);
  });
});
