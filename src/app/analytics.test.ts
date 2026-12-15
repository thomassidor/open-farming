import { afterEach, describe, expect, it, vi } from 'vitest';
import { track, trackCommand } from './analytics';
import type { Command } from '../sim/apply';

type Sent = [string, Record<string, string | number> | undefined];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('analytics', () => {
  it('queues events until the tracker loads, each with the version', () => {
    const w: { tallykeeper?: ((n: string, p?: unknown) => void) & { q?: Sent[] } } = {};
    vi.stubGlobal('window', w);
    track('Panel opened', { panel: 'finance' });
    expect(w.tallykeeper?.q).toEqual([['Panel opened', { panel: 'finance', version: expect.any(String) }]]);
  });

  it('counts milestone commands with plain choices only, and ignores the rest', () => {
    const sent: Sent[] = [];
    vi.stubGlobal('window', { tallykeeper: (n: string, p?: Record<string, string | number>) => sent.push([n, p]) });
    trackCommand({ type: 'buyMachine', machine: 'tractorSmall' });
    trackCommand({ type: 'leaseField', fieldId: 'f12' } as unknown as Command);
    trackCommand({ type: 'setSpeed' } as unknown as Command);
    expect(sent.map(([n, p]) => [n, { ...p, version: undefined }])).toEqual([
      ['Machine bought', { machine: 'tractorSmall', version: undefined }],
      ['Field acquired', { how: 'lease', version: undefined }],
    ]);
  });

  it('never throws, even when the tracker does', () => {
    vi.stubGlobal('window', { tallykeeper: () => { throw new Error('blocked'); } });
    expect(() => track('Farm started')).not.toThrow();
  });
});
