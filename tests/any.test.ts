import { AbortController, AbortSignal } from '../src/ponyfill';

const AS = AbortSignal as any;

describe('AbortSignal.any() with a long-lived source', () => {
  it('keeps every live dependent through compaction, drops the released ones', () => {
    const app = new (AbortController as any)();
    const live: any[] = [];
    let fired = 0;
    for (let i = 0; i < 300; i++) {
      const request = new (AbortController as any)();
      const signal = AS.any([app.signal, request.signal]);
      signal.addEventListener('abort', () => fired++);
      if (i % 3 === 0) {
        request.abort('done ' + i);
        expect(signal.reason).toBe('done ' + i);
      } else {
        live.push(signal);
      }
    }
    expect(fired).toBe(100);
    app.abort('app');
    expect(fired).toBe(300);
    expect(live.every((s) => s.aborted && s.reason === 'app')).toBe(true);
  });

  it('follows the sources of a nested any() after compaction', () => {
    const a = new (AbortController as any)();
    for (let i = 0; i < 40; i++) {
      const c = new (AbortController as any)();
      AS.any([a.signal, c.signal]);
      c.abort();
    }
    const inner = AS.any([a.signal]);
    const outer = AS.any([inner]);
    a.abort('why');
    expect(inner.reason).toBe('why');
    expect(outer.reason).toBe('why');
  });
});
