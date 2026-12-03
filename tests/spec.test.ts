import '../bench/spec.js';
(window as any).ABORT_SPEC_NO_THROW = true;
import { AbortController, AbortSignal } from '../src/ponyfill';

type Row = [string, string, number];
const run = (AC: any, AS: any): Promise<Row[]> => new Promise((resolve) => (window as any).ABORT_SPEC(AC, AS, resolve));
const failures = (rows: Row[]): string[] => rows.filter((r) => r[2] === 0).map((r) => r[0] + ': ' + r[1]);

describe('bench/spec.js', () => {
  it('passes every check against the native classes (the checks agree with the spec)', async () => {
    const rows = await run(window.AbortController, window.AbortSignal);
    expect(rows.length).toBeGreaterThan(40);
    expect(failures(rows)).toEqual([]);
  });

  /*
   * Known: state lives in plain fields, so Object.keys() sees them. Hiding them
   * takes a defineProperty per field per signal, the cost this library avoids.
   */
  it('passes every check against ours but the two Object.keys ones', async () => {
    expect(failures(await run(AbortController, AbortSignal)).map((f) => f.split(':')[0])).toEqual([
      'Object.keys(signal) is empty',
      'Object.keys(controller) is empty',
    ]);
  });
});
