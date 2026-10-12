// The game host, headless: the core's clock, commands, saves and replays, and the protocol that
// keeps a client's copy of the game in step with the host's.
import { describe, expect, it } from 'vitest';
import type { Command } from '../sim/apply';
import { replayAll } from '../sim/replay';
import { PLAYER, addPlayerFarm, newGame, ownershipErrors, type FarmId, type FieldInfo, type GameState } from '../sim/state';
import { unlockAll } from '../sim/progress';
import { inWindow, toDate } from '../sim/calendar';
import { CROPS, type CropId } from '../sim/data';
import { HOME, PASTURE, testContext } from '../sim/testkit';
import { HostCore, MAX_STEP_SEC } from './core';
import { LocalHost } from './local';
import { HostClient } from './host';
import { SPEEDS, applyPatch, type ClientMessage, type HostMessage } from './protocol';

const OTHER_HOME: FieldInfo = { id: 'f3', ha: 8, soil: 0.7, perimeterM: 1200, realCrop: 'Vinterhvede' };
const SPARE: FieldInfo = { id: 'f4', ha: 6, soil: 0.55, perimeterM: 1000, realCrop: 'Vårbyg' };
const CTX = testContext([HOME, PASTURE, OTHER_HOME, SPARE]);
const json = (v: unknown) => JSON.stringify(v);

/** A core with its outgoing messages collected. */
function core() {
  const out: HostMessage[] = [];
  const host = new HostCore(CTX, (m) => out.push(m));
  return { host, out };
}

/** A game with two players, both unlocked and with money to spend, and neighbours. */
function twoPlayerGame(seed = 7): GameState {
  const s = newGame('test', seed);
  addPlayerFarm(s, 'p2');
  for (const farm of Object.values(s.farms)) unlockAll(farm);
  return s;
}

/** A host in the page with its timer off, so tests step the clock themselves. */
const localHost = (opts: { freeze?: boolean } = {}) => new LocalHost(CTX, { timer: false, ...opts });

describe('HostCore', () => {
  it('opens a new game and sends it whole', () => {
    const { host, out } = core();
    host.open({ newGame: { regionId: 'test', seed: 3, difficulty: 'cozy' } });
    expect(out).toHaveLength(1);
    const full = out[0];
    expect(full.t).toBe('full');
    if (full.t !== 'full') return;
    expect(full.game).toEqual(newGame('test', 3, 'cozy'));
    // A copy, never the live game.
    expect(full.game).not.toBe(host.state);
  });

  it('applies commands, sends the change at once, and leaves refusals unsent', () => {
    const { host, out } = core();
    host.open({ state: newGame('test', 3) });
    out.length = 0;
    expect(host.send(PLAYER, { type: 'startFarm', fieldId: HOME.id })).toBeNull();
    expect(out).toHaveLength(1);
    expect(out[0].t).toBe('patch');
    expect(host.send(PLAYER, { type: 'buyField', fieldId: 'nowhere' })).toBeTypeOf('string');
    expect(out).toHaveLength(1);
  });

  it('runs the clock at the chosen speed, only once a player has a farm, and stops when paused', () => {
    const { host } = core();
    host.open({ state: newGame('test', 3) });
    const h0 = host.state!.world.hour;
    host.advance(1, 0);
    expect(host.state!.world.hour).toBe(h0); // no farm yet
    host.send(PLAYER, { type: 'startFarm', fieldId: HOME.id });
    host.setSpeed(3); // Fast: 8 game hours a real second
    for (let i = 0; i < 10; i++) host.advance(0.025, i * 100);
    expect(host.state!.world.hour).toBe(h0 + 2);
    host.setSpeed(0);
    host.advance(0.2, 2000);
    expect(host.state!.world.hour).toBe(h0 + 2);
    // A long stall counts as a short step, so the host never races to catch up.
    host.setSpeed(4);
    host.advance(10, 3000);
    expect(host.state!.world.hour).toBe(h0 + 2 + MAX_STEP_SEC * SPEEDS[4]);
  });

  it('tells clients the clock: the hour with its fraction, and the rate', () => {
    const { host, out } = core();
    host.open({ state: newGame('test', 3) });
    host.send(PLAYER, { type: 'startFarm', fieldId: HOME.id });
    host.setSpeed(3);
    host.advance(0.2, 0); // 1.6 hours
    const last = out.at(-1)!;
    expect(last.t).toBe('patch');
    if (last.t !== 'patch') return;
    expect(last.clock.hoursPerSec).toBe(SPEEDS[3]);
    expect(last.clock.hour).toBeCloseTo(host.state!.world.hour + 0.6, 9);
  });

  it('gives a snapshot that saves and loads into the same game', () => {
    const a = core().host;
    a.open({ state: twoPlayerGame() });
    a.send(PLAYER, { type: 'startFarm', fieldId: HOME.id, rivals: 2 });
    a.setSpeed(4);
    for (let i = 0; i < 100; i++) a.advance(0.25, i * 250);
    const saved = JSON.parse(JSON.stringify(a.snapshot()));
    const b = core().host;
    b.open({ state: saved });
    b.setSpeed(4);
    for (let i = 0; i < 100; i++) {
      a.advance(0.25, i * 250);
      b.advance(0.25, i * 250);
    }
    expect(json(b.state)).toBe(json(a.state));
  });

  it("replays the session's commands to the host's state, across two farms", () => {
    const { host } = core();
    host.open({ state: twoPlayerGame() });
    expect(host.send(PLAYER, { type: 'startFarm', fieldId: HOME.id, rivals: 1 })).toBeNull();
    expect(host.send('p2', { type: 'startFarm', fieldId: OTHER_HOME.id })).toBeNull();
    // A field has one owner, whoever asks first.
    expect(host.send('p2', { type: 'buyField', fieldId: HOME.id })).toMatch(/belongs to/);
    host.setSpeed(3);
    for (let i = 0; i < 40; i++) host.advance(0.25, i * 250);
    expect(host.send('p2', { type: 'leaseField', fieldId: SPARE.id })).toBeNull();
    for (let i = 0; i < 40; i++) host.advance(0.25, i * 250);
    const r = host.replay()!;
    expect(r.record.entries.map((e) => e.farmId)).toEqual([PLAYER, 'p2', 'p2']);
    expect(json(replayAll(r.record, CTX))).toBe(json(r.state));
    expect(ownershipErrors(r.state)).toEqual([]);
  });

  it('starts the replay record afresh after a debug change', () => {
    const { host } = core();
    host.open({ state: newGame('test', 3) });
    host.send(PLAYER, { type: 'startFarm', fieldId: HOME.id });
    host.debug((s) => {
      s.farms.p1.money = 9_000_000;
    });
    expect(host.send(PLAYER, { type: 'buyField', fieldId: SPARE.id })).toBeNull();
    const r = host.replay()!;
    expect(r.record.start.farms.p1.money).toBe(9_000_000);
    expect(json(replayAll(r.record, CTX))).toBe(json(r.state));
  });

  it('runs debug code sent as source only when allowed', () => {
    const out: HostMessage[] = [];
    const locked = new HostCore(CTX, (m) => out.push(m));
    locked.open({ state: newGame('test', 3) });
    locked.handle({ t: 'debug', id: 1, fn: '(s) => { s.farms.p1.money = 1 }' });
    expect(out.at(-1)).toMatchObject({ t: 'reply', id: 1, error: expect.any(String) });
    const open = new HostCore(CTX, (m) => out.push(m), { debugSource: true });
    open.open({ state: newGame('test', 3) });
    open.handle({ t: 'debug', id: 2, fn: '(s, arg) => (s.farms.p1.money = arg)', arg: 123 });
    expect(out.at(-1)).toMatchObject({ t: 'reply', id: 2, value: 123 });
    expect(open.state!.farms.p1.money).toBe(123);
  });
});

/** A client whose messages to the host cross as JSON text, as they would over a network. */
class WireClient extends HostClient {
  readonly kind = 'remote';
  readonly core: HostCore;
  /** Drop the next host message, as a lossy transport might. */
  dropNext = false;
  constructor() {
    super(true);
    this.core = new HostCore(CTX, (m) => {
      if (this.dropNext && m.t === 'patch') {
        this.dropNext = false;
        return;
      }
      this.receive(JSON.parse(JSON.stringify(m)));
    }, { debugSource: true });
  }
  protected post(msg: ClientMessage) {
    this.core.handle(JSON.parse(JSON.stringify(msg)));
  }
  dispose() {}
}

/** Two players farming for `years`: they settle, buy and lease land, and keep their fields worked. */
async function playYears(client: HostClient & { core: HostCore }, years: number, check: (day: number) => void) {
  const send = (farmId: FarmId, cmd: Command) => client.send(farmId, cmd);
  await client.open({ state: twoPlayerGame(11) });
  expect(await send(PLAYER, { type: 'startFarm', fieldId: HOME.id, rivals: 3 })).toBeNull();
  expect(await send('p2', { type: 'startFarm', fieldId: OTHER_HOME.id })).toBeNull();
  await client.debug((s) => {
    for (const f of Object.values(s.farms)) if (f.controller.kind === 'human') f.money = 5_000_000;
  });
  await send(PLAYER, { type: 'buyField', fieldId: PASTURE.id });
  await send(PLAYER, { type: 'buildFence', fieldId: PASTURE.id });
  await send(PLAYER, { type: 'placeBuilding', building: 'trough', fieldId: PASTURE.id, lon: 11.882, lat: 55.702, rotation: 0 });
  await send(PLAYER, { type: 'buyAnimals', species: 'sheep', count: 10, location: { kind: 'field', id: PASTURE.id } });
  await send('p2', { type: 'leaseField', fieldId: SPARE.id });
  const rotation: CropId[] = ['springBarley', 'winterWheat'];
  let speed = 4;
  client.setSpeed(speed);
  for (let day = 0; day < years * 365; day++) {
    const s = client.game!;
    for (const [farmId, fieldId] of [[PLAYER, HOME.id], ['p2', OTHER_HOME.id], ['p2', SPARE.id]] as const) {
      const f = s.farms[farmId]?.fields[fieldId];
      if (!f || f.jobId) continue;
      const crop = rotation[day % 2];
      if (f.status === 'ripe') await send(farmId, { type: 'startJob', fieldId, kind: 'harvest', contractor: true });
      else if (f.status === 'stubble') await send(farmId, { type: 'startJob', fieldId, kind: 'plow', contractor: true });
      else if (f.status === 'plowed' && inWindow(toDate(s.world.hour).dayOfYear, CROPS[crop].sowWindow)) await send(farmId, { type: 'startJob', fieldId, kind: 'sow', contractor: true, crop });
    }
    if (day % 30 === 20) await send(PLAYER, { type: 'sell', commodity: 'barley', tonnes: 10 });
    // Vary the speed now and then, as a player would.
    if (day % 97 === 0) client.setSpeed((speed = speed === 4 ? 3 : 4));
    // One game day, in steps of a frame or so.
    const end = client.core.state!.world.hour + 24;
    while (client.core.state!.world.hour < end) client.core.advance(Math.min(0.25, (end - client.core.state!.world.hour) / SPEEDS[speed] + 1e-9), day * 1000);
    check(day);
  }
}

describe('the update protocol', () => {
  it("keeps a client's copy equal to the host's over years of two players' farming, through JSON", async () => {
    const client = new WireClient();
    let checks = 0;
    await playYears(client, 2, (day) => {
      if (day % 15 !== 0) return;
      checks++;
      // Equal as text too, so a save made from either would be the same file.
      expect(json(client.game)).toBe(json(client.core.state));
    });
    expect(checks).toBeGreaterThan(45);
    expect(json(client.game)).toBe(json(client.core.state));
    expect(Object.keys(client.game!.farms).sort()).toEqual(['p1', 'p2', 'r1', 'r2', 'r3']);
    expect(Object.keys(client.game!.farms.p1.fields)).toContain(PASTURE.id);
  }, 30_000);

  it('asks for the whole game again after a missed update, and catches up', async () => {
    const client = new WireClient();
    await client.open({ state: newGame('test', 5) });
    await client.send(PLAYER, { type: 'startFarm', fieldId: HOME.id });
    client.dropNext = true;
    expect(await client.send(PLAYER, { type: 'takeLoan', amount: 100_000 })).toBeNull();
    // The patch with the loan was lost: the next update is out of sequence, so the client resyncs.
    const epoch = client.epoch;
    client.setSpeed(3);
    client.core.advance(0.25, 0);
    expect(client.epoch).toBe(epoch + 1);
    expect(json(client.game)).toBe(json(client.core.state));
    expect(client.game!.farms.p1.loan).toBe(client.core.state!.farms.p1.loan);
  });

  it('shares unchanged parts between updates and freezes what it hands out', async () => {
    const host = localHost({ freeze: true });
    await host.open({ state: newGame('test', 5) });
    expect(await host.send(PLAYER, { type: 'startFarm', fieldId: HOME.id })).toBeNull();
    const before = host.game!;
    expect(await host.send(PLAYER, { type: 'takeLoan', amount: 100_000 })).toBeNull();
    const after = host.game!;
    expect(after).not.toBe(before);
    expect(after.farms.p1.money).toBe(before.farms.p1.money + 100_000);
    expect(after.world).toBe(before.world); // the world didn't change
    expect(Object.isFrozen(after.farms.p1)).toBe(true);
    expect(() => {
      (after.farms.p1 as { money: number }).money = 1;
    }).toThrow();
    expect(host.game).not.toBe(host.core.state);
  });

  it('carries the clock on between updates, never past the hour it has', async () => {
    const host = localHost();
    await host.open({ state: newGame('test', 5) });
    await host.send(PLAYER, { type: 'startFarm', fieldId: HOME.id });
    host.setSpeed(2);
    host.step(0.2, 1000); // 0.15 game hours at Normal: no new hour, so no update; the clock was sent with the speed
    const t0 = performance.now();
    const a = host.clockAt(t0);
    expect(a.hoursPerSec).toBe(SPEEDS[2]);
    const b = host.clockAt(t0 + 100);
    expect(b.frac).toBeGreaterThan(a.frac);
    const ahead = host.clockAt(t0 + 10_000).frac;
    expect(ahead).toBeLessThan(1);
    // Pausing tells the clients the host's own time, which is behind what they carried on to:
    // they hold still rather than step back.
    host.setSpeed(0);
    const paused = host.clockAt(t0 + 20_000);
    expect(paused.hoursPerSec).toBe(0);
    expect(paused.frac).toBe(ahead);
  });

  it('applies a patch without changing the state it started from', () => {
    const prev = Object.freeze({ a: Object.freeze({ b: 1, c: Object.freeze({ d: 2 }) }), e: Object.freeze([1, 2]) });
    const next = applyPatch(prev, { del: [['a', 'b']], set: [[['a', 'c', 'd'], 3], [['e'], [3]], [['f', 'g'], 4]] });
    expect(next).toEqual({ a: { c: { d: 3 } }, e: [3], f: { g: 4 } });
    expect(prev).toEqual({ a: { b: 1, c: { d: 2 } }, e: [1, 2] });
  });
});
