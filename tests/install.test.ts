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
});
