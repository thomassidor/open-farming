// Crops and soil: the growing season, rotation, fertility and lime, weather damage, and crop content.
import { describe, expect, it } from 'vitest';
import { buyField, sell, setSowReminder, startOrganic } from './commands';
import { startJob } from './jobs';
import { jobBlocker, quoteJob } from './work';
import { tickHours } from './tick';
import { areaPayment, storageCapacity } from './economy';
import { dailyCrops, effectiveHa, expectedYield, isBreakCrop, limeFactor, realCropId, rotationFactor } from './crops';
import { diseaseName, needsCare, outbreakReduction, pestName } from './protection';
import { inWindow, toDate } from './calendar';
import { AREA_PAYMENT_PER_HA, PRESSURE, type CropId, LIME, SPREADS, WILDFLOWER_BONUS_PER_HA, CROPS, DIFFICULTY, N_MAX, SOWING } from './data';
import { HOME, PASTURE, farm, grow, runUntil } from './testkit';

describe('crop lifecycle', () => {
  it('ploughs, sows barley in spring, grows, harvests into storage and sells', () => {
    const s = farm();
    expect(s.fields.f1.status).toBe('stubble');
    expect(startJob(s, 'f1', 'plow', true)).toBeNull();
    runUntil(s, () => s.fields.f1.status === 'plowed', 10);
    expect(startJob(s, 'f1', 'sow', true, 'springBarley')).toBeNull();
    runUntil(s, () => s.fields.f1.status === 'growing', 10);
    expect(s.fields.f1.sowFactor).toBe(1);

    runUntil(s, () => s.fields.f1.status === 'ripe', 220);
    const ripe = toDate(s.hour);
    expect(ripe.month).toBeGreaterThanOrEqual(7);
    expect(ripe.month).toBeLessThanOrEqual(9);

    const expected = expectedYield(s, s.fields.f1);
    // 10 ha * 6 t/ha * soil factor ~1.06 * health
    expect(expected).toBeGreaterThan(45);
    expect(expected).toBeLessThan(70);

    expect(startJob(s, 'f1', 'harvest', true)).toBeNull();
    runUntil(s, () => s.fields.f1.status === 'stubble', 10);
    const stored = s.storage.barley;
    expect(stored).toBeGreaterThan(0);
    expect(stored).toBeLessThanOrEqual(storageCapacity(s));

    const before = s.money;
    expect(sell(s, 'barley', stored)).toBeNull();
    expect(s.money).toBeGreaterThan(before);
    expect(s.storage.barley).toBe(0);
  });

  it('penalises sowing out of season and without ploughing', () => {
    const s = farm();
    s.hour += 24 * 120; // late June
    expect(startJob(s, 'f1', 'sow', true, 'winterWheat')).toBeNull();
    expect(s.fields.f1.sowFactor).toBeCloseTo(SOWING.outOfSeason * SOWING.unploughed);
  });

  it('a poor grass sowing thins the first cut only', () => {
    const s = farm();
    const f = s.fields.f1;
    Object.assign(f, { crop: 'grass', status: 'grass', growth: 1, health: 1, sowFactor: 1 });
    const full = expectedYield(s, f);
    f.sowFactor = 0.55 * 0.85;
    expect(expectedYield(s, f)).toBeCloseTo(full * 0.55 * 0.85);
    expect(startJob(s, 'f1', 'mow', true)).toBeNull();
    runUntil(s, () => !f.jobId, 10);
    expect(f.sowFactor).toBe(1);
  });

  it('reminds you once, in the morning, when a sowing window opens', () => {
    const s = farm();
    // 1 March: winter wheat is out of season until its autumn window
    expect(inWindow(toDate(s.hour).dayOfYear, CROPS.winterWheat.sowWindow)).toBe(false);
    expect(setSowReminder(s, 'f1', 'winterWheat', true)).toBeNull();
    runUntil(s, () => s.log.some((e) => e.kind === 'reminder' && e.fieldId), 300);
    const d = toDate(s.hour);
    expect(d.hour).toBe(6);
    expect(inWindow(d.dayOfYear, CROPS.winterWheat.sowWindow)).toBe(true);
    expect(s.log.at(-1)).toMatchObject({ kind: 'reminder', fieldId: 'f1' });
    expect(s.reminders).toHaveLength(0);
  });
});

describe('soil and rotation', () => {
  it('rewards a break crop and penalises the same family again, twice as hard on Challenging', () => {
    const cozy = DIFFICULTY.cozy.rotationPenalty;
    const hard = DIFFICULTY.hard.rotationPenalty;
    expect(rotationFactor(['winterRapeseed'], 'winterWheat', cozy)).toBeGreaterThan(1);
    expect(rotationFactor(['springBarley'], 'winterWheat', cozy)).toBeLessThan(1);
    expect(rotationFactor(['springBarley', 'springBarley'], 'springBarley', cozy)).toBeLessThan(rotationFactor(['springBarley'], 'springBarley', cozy));
    expect(1 - rotationFactor(['springBarley'], 'springBarley', hard)).toBeGreaterThanOrEqual(2 * (1 - rotationFactor(['springBarley'], 'springBarley', cozy)));
    // catch crops are invisible to the rotation, and grass is never penalised
    expect(rotationFactor(['springBarley', 'catchCrop'], 'springBarley', cozy)).toBe(rotationFactor(['springBarley'], 'springBarley', cozy));
    expect(rotationFactor(['grass'], 'grass', hard)).toBe(1);
    expect(rotationFactor(['potatoes', 'potatoes', 'potatoes'], 'potatoes', hard)).toBeGreaterThanOrEqual(0.5);
  });

  it('remembers the real crop, so barley on a barley field yields less', () => {
    const s = farm();
    expect(s.fields.f1.history).toEqual(['springBarley']);
    expect(startJob(s, 'f1', 'sow', true, 'springBarley')).toBeNull();
    expect(s.fields.f1.rotation).toBeCloseTo(1 - DIFFICULTY.cozy.rotationPenalty);
  });

  it('a harvest takes nitrogen out; fertiliser and a ploughed-in catch crop put it back', () => {
    const s = farm();
    const f = s.fields.f1;
    Object.assign(f, { status: 'ripe', crop: 'springBarley', growth: 1 });
    const n0 = f.nitrogen;
    expect(startJob(s, 'f1', 'harvest', true)).toBeNull();
    runUntil(s, () => f.status === 'stubble', 10);
    expect(f.nitrogen).toBeLessThan(n0 - 0.25);
    expect(f.history.at(-1)).toBe('springBarley');

    const before = s.money;
    const n1 = f.nitrogen;
    expect(startJob(s, 'f1', 'spread', true)).toBeNull();
    expect(s.ledger[1]['Fertiliser']).toBeCloseTo(-SPREADS.fertiliser.perHa * effectiveHa(s, f));
    expect(before - s.money).toBeGreaterThan(SPREADS.fertiliser.perHa * 10);
    runUntil(s, () => !f.jobId, 10);
    expect(f.nitrogen).toBeGreaterThan(n1 + 0.3);

    Object.assign(f, { status: 'growing', crop: 'catchCrop', growth: 1 });
    expect(startJob(s, 'f1', 'sow', true, 'springBarley')).toMatch(/catch crop/i);
    expect(startJob(s, 'f1', 'harvest', true)).toMatch(/nothing ripe/i);
    const n2 = f.nitrogen;
    expect(startJob(s, 'f1', 'plow', true)).toBeNull();
    runUntil(s, () => f.status === 'plowed', 10);
    expect(f.nitrogen).toBeGreaterThan(n2 + 0.2);
  });

  it('will not spread on a crop that is too far grown', () => {
    const s = farm();
    Object.assign(s.fields.f1, { status: 'growing', crop: 'springBarley', growth: 0.6 });
    expect(startJob(s, 'f1', 'spread', true)).toMatch(/too far grown/i);
  });

  it('keeps fertility within bounds over 20 years of grass, cropping and fertiliser', () => {
    const s = farm();
    s.money = 1e9;
    expect(buyField(s, PASTURE)).toBeNull();
    for (let y = 0; y < 20; y++) {
      for (const id of ['f1', 'f2']) {
        const f = s.fields[id];
        if (!f.jobId) {
          if (f.status === 'ripe') startJob(s, id, 'harvest', true);
          else if (f.status === 'stubble' || f.status === 'plowed') startJob(s, id, 'sow', true, 'springBarley');
          else if (f.status === 'grass' && f.growth > 0.5) startJob(s, id, 'mow', true);
          if (!f.jobId && y % 2 === 0) startJob(s, id, 'spread', true);
        }
      }
      for (let d = 0; d < 365; d += 7) {
        tickHours(s, 24 * 7);
        for (const f of Object.values(s.fields)) {
          expect(f.nitrogen).toBeGreaterThanOrEqual(0);
          expect(f.nitrogen).toBeLessThanOrEqual(N_MAX);
        }
      }
    }
  });

  it('lime leaches away slowly, fertiliser sours the soil, and liming puts it right', () => {
    const s = farm();
    const f = s.fields.f1;
    const start = f.lime;
    tickHours(s, 24 * 365);
    expect(start - f.lime).toBeCloseTo(LIME.lossPerYear, 2);
    const before = f.lime;
    expect(startJob(s, 'f1', 'spread', true, null, null, { source: 'fertiliser' })).toBeNull();
    runUntil(s, () => !f.jobId, 10);
    expect(f.lime).toBeLessThan(before - 0.02);
    f.lime = 0.3;
    expect(limeFactor(f, 'fieldBeans')).toBeLessThan(limeFactor(f, 'winterRye'));
    expect(limeFactor(f, 'fieldBeans')).toBeGreaterThan(0.5);
    expect(startJob(s, 'f1', 'spread', true, null, null, { source: 'lime' })).toBeNull();
    runUntil(s, () => !f.jobId, 10);
    expect(f.lime).toBeCloseTo(0.3 + SPREADS.lime.lime, 1);
    expect(s.ledger[toDate(s.hour).year]['Lime']).toBeLessThan(0);
  });
});

describe('weather damage', () => {
  it('hard frost hurts small winter crops, and storms flatten ripe grain', () => {
    const s = farm();
    const f = s.fields.f1;
    Object.assign(f, { status: 'growing', crop: 'winterWheat', growth: 0.05, health: 1 });
    s.weather = { ...s.weather, kind: 'frost' };
    dailyCrops(s, toDate(s.hour));
    expect(f.health).toBeCloseTo(1 - DIFFICULTY.cozy.frostKill + 0.002, 2);
    Object.assign(f, { status: 'ripe', crop: 'springBarley', growth: 1, health: 1 });
    s.weather = { ...s.weather, kind: 'storm' };
    dailyCrops(s, toDate(s.hour));
    expect(f.health).toBeLessThan(1 - DIFFICULTY.cozy.stormLodging + 0.001);
  });
});

describe('more crops', () => {
  it('beans feed the soil and break the cereal rotation', () => {
    const s = farm();
    const f = s.fields.f1;
    f.nitrogen = 0.6;
    grow(s, 'fieldBeans');
    expect(startJob(s, 'f1', 'harvest', true)).toBeNull();
    runUntil(s, () => f.status === 'stubble', 20);
    expect(s.storage.beans).toBeGreaterThan(20);
    expect(f.nitrogen).toBeGreaterThan(0.75); // fixed more than the harvest took
    expect(rotationFactor(f.history, 'winterWheat', 0.08)).toBeGreaterThan(1);
  });

  it('sugar beet goes straight to the factory, and maize into the silage store', () => {
    const s = farm();
    s.money = 5e6;
    grow(s, 'sugarBeet');
    const before = s.ledger[1]?.['Crop sales'] ?? 0;
    expect(startJob(s, 'f1', 'harvest', true)).toBeNull();
    runUntil(s, () => s.fields.f1.status === 'stubble', 30);
    expect(s.storage.sugarBeet).toBe(0);
    expect((s.ledger[1]?.['Crop sales'] ?? 0) - before).toBeGreaterThan(100_000);

    const t = farm();
    t.money = 5e6;
    grow(t, 'maize');
    expect(quoteJob(t, t.fields.f1, 'harvest', false).reason).toMatch(/forage harvester/i);
    expect(startJob(t, 'f1', 'harvest', true)).toBeNull();
    runUntil(t, () => t.fields.f1.status === 'stubble', 30);
    expect(t.storage.silage).toBeGreaterThan(80);
    expect(t.storage.straw).toBe(0); // maize leaves no straw
  });

  it('a wildflower meadow earns the biodiversity payment and keeps pests down', () => {
    const s = farm();
    expect(buyField(s, { ...PASTURE, realCrop: 'Vårbyg' })).toBeNull();
    s.fields.f2.status = 'growing';
    s.fields.f2.crop = 'wildflowers';
    expect(areaPayment(s)).toBe((HOME.ha + PASTURE.ha) * AREA_PAYMENT_PER_HA + PASTURE.ha * WILDFLOWER_BONUS_PER_HA);
    expect(outbreakReduction(s)).toBe(0.5);
  });
});

describe('crop care', () => {
  it('organic farms may hoe and release ladybirds, but not spray chemicals', () => {
    const s = farm();
    expect(startOrganic(s)).toBeNull();
    grow(s, 'springBarley');
    const f = s.fields.f1;
    expect(jobBlocker(s, f, 'spray', null, { product: 'insecticide' })).toMatch(/ripe/i);
    f.status = 'growing';
    f.growth = 0.2;
    f.weeds = 0.4;
    f.pests = 0.4;
    expect(startJob(s, 'f1', 'spray', true, null, null, { product: 'herbicide' })).toMatch(/organic/i);
    expect(startJob(s, 'f1', 'spray', true, null, null, { product: 'biocontrol' })).toBeNull();
    runUntil(s, () => !f.jobId, 10);
    expect(f.pests).toBeLessThan(0.25);
    expect(startJob(s, 'f1', 'weed', true)).toBeNull();
    runUntil(s, () => !f.jobId, 10);
    expect(f.weeds).toBeLessThan(0.25);
    expect(startJob(s, 'f1', 'spread', true, null, null, { source: 'fertiliser' })).toMatch(/organic/i);
    expect(startJob(s, 'f1', 'spread', true, null, null, { source: 'pellets' })).toBeNull();
  });
});

describe('crop content', () => {
  it('maps real Danish crop names to game crops, grass first', () => {
    expect(realCropId('Vårbyg')).toBe('springBarley');
    expect(realCropId('Vinterhvede')).toBe('winterWheat');
    expect(realCropId('Vinterrug')).toBe('winterRye');
    expect(realCropId('Hestebønner')).toBe('fieldBeans');
    expect(realCropId('Sukkerroer til fabrik')).toBe('sugarBeet');
    expect(realCropId('Permanent græs, normalt udbytte')).toBe('grass');
    expect(realCropId('Vårbyg med græsudlæg')).toBe('grass'); // a grass field once the barley is off
    expect(realCropId('Landbrugsarealer, ikke dyrket')).toBeNull(); // "rug" inside "landbrug" is not rye
  });

  it('derives the break crops from their families, as the goals always listed them', () => {
    const breakCrops = (Object.keys(CROPS) as CropId[]).filter(isBreakCrop);
    expect(new Set(breakCrops)).toEqual(new Set(['winterRapeseed', 'fieldBeans', 'potatoes', 'sugarBeet', 'grass']));
  });

  it('names pests and disease by crop', () => {
    expect(pestName('winterRapeseed')).toBe('pollen beetles');
    expect(pestName('springBarley')).toBe('aphids');
    expect(diseaseName('potatoes')).toBe('blight');
    expect(diseaseName('oats')).toBe('mildew');
    expect(diseaseName('winterRapeseed')).toBe('leaf disease');
  });

  it('marks a growing crop as needing care once a pressure is worth treating', () => {
    const s = farm();
    const f = s.fields.f1;
    Object.assign(f, { status: 'growing', crop: 'springBarley', growth: 0.2, weeds: PRESSURE.careAt - 0.01, pests: 0, disease: 0 });
    expect(needsCare(f)).toBe(false);
    f.disease = PRESSURE.careAt;
    expect(needsCare(f)).toBe(true);
    Object.assign(f, { crop: 'catchCrop' });
    expect(needsCare(f)).toBe(false); // nothing to treat on a catch crop
  });
});
