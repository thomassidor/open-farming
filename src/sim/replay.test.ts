import { describe, expect, it } from 'vitest';
import { type Command } from './apply';
import { applyLogged, replay, replayAll, replayRecord, type CommandEntry } from './replay';
import { PLAYER, newGame, type FieldInfo, type GameState } from './state';
import { tickHours } from './tick';
import { inWindow, toDate } from './calendar';
import { CROPS } from './data';
import { HOME, PASTURE, testContext } from './testkit';

const SPARE: FieldInfo = { id: 'f5', ha: 4, soil: 0.7, perimeterM: 900, realCrop: 'Vårbyg' };
const CTX = testContext([HOME, PASTURE, SPARE]);

/** A year of play through commands only, the way the UI plays: commands between hours of the clock. */
function play(): { start: GameState; log: CommandEntry[]; end: GameState } {
  const s = newGame('test', 99, 'hard');
  const start = structuredClone(s);
  const log: CommandEntry[] = [];
  const send = (cmd: Command) => applyLogged(s, log, PLAYER, cmd, CTX);
  send({ type: 'startFarm', fieldId: HOME.id, rivals: 2 });
  send({ type: 'placeBuilding', building: 'farmhouse', fieldId: HOME.id, lon: 9.92, lat: 55.255, rotation: 0 });
  send({ type: 'leaseField', fieldId: PASTURE.id });
  send({ type: 'buyField', fieldId: SPARE.id }); // may be refused for want of money: then it isn't logged
  send({ type: 'buyField', fieldId: 'f404' }); // refused: no such field
  for (let day = 0; day < 365; day++) {
    for (const id of Object.keys(s.farms.p1.fields)) {
      const f = s.farms.p1.fields[id];
      if (f.jobId) continue;
      if (f.status === 'ripe') send({ type: 'startJob', fieldId: id, kind: 'harvest', contractor: true });
      else if (f.status === 'stubble' || f.status === 'grass') send({ type: 'startJob', fieldId: id, kind: 'plow', contractor: true });
      else if (f.status === 'plowed' && inWindow(toDate(s.world.hour).dayOfYear, CROPS.springBarley.sowWindow))
        send({ type: 'startJob', fieldId: id, kind: 'sow', contractor: true, crop: 'springBarley' });
    }
    if (day % 30 === 20) send({ type: 'sell', commodity: 'barley', tonnes: s.farms.p1.storage.barley });
    if (day === 40) send({ type: 'takeLoan', amount: 50_000 });
    // Commands at odd hours too, not only at midnight.
    tickHours(s, 7 + (day % 5));
    if (day === 100) send({ type: 'repayLoan', amount: 20_000 });
    tickHours(s, 24 - 7 - (day % 5));
  }
  return { start, log, end: s };
}

describe('replay', () => {
  const run = play();

  it('logs only the commands that were done', () => {
    expect(run.log.length).toBeGreaterThan(5);
    expect(run.log.some((e) => e.cmd.type === 'buyField' && e.cmd.fieldId === 'f404')).toBe(false);
    expect(run.log.map((e) => e.hour)).toEqual([...run.log.map((e) => e.hour)].sort((a, b) => a - b));
  });

  it('plays the log again to exactly the same state', () => {
    const again = replay(run.start, run.log, CTX, run.end.world.hour);
    expect(JSON.stringify(again)).toBe(JSON.stringify(run.end));
  });

  it('survives being written out as JSON, like a downloaded bug report', () => {
    const record = JSON.parse(JSON.stringify(replayRecord(run.start, run.log, run.end.world.hour)));
    expect(JSON.stringify(replayAll(record, CTX))).toBe(JSON.stringify(run.end));
  });

  it('says so when a log no longer fits the game', () => {
    const broken: CommandEntry[] = [...run.log.slice(0, 2), { hour: run.log[1].hour, farmId: PLAYER, cmd: { type: 'repayLoan', amount: 1e12 } }];
    expect(() => replay(run.start, broken, CTX)).toThrow(/diverged at entry 2/);
  });
});
