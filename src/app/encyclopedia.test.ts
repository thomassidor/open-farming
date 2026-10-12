import { describe, expect, it } from 'vitest';
import { CROPS, SPECIES, type CropId, type Species } from '../sim/data';
import { formatWindow, inMonths, toDate } from '../sim/calendar';
import { farm, fresh, grow } from '../sim/testkit';
import { animalFacts, animalSummary, animalText, cropFacts, cropHarvestMonths, cropSummary, cropText } from './encyclopedia';

const crops = Object.keys(CROPS) as CropId[];
const species = Object.keys(SPECIES) as Species[];
const text = (facts: { label: string; value: string }[]) => facts.map((f) => `${f.label}: ${f.value}`).join('\n');

describe('encyclopedia', () => {
  it('has a page and a hover card for every crop and animal', () => {
    for (const id of crops) {
      expect(cropText(id).length, id).toBeGreaterThan(60);
      expect(cropFacts(id).length, id).toBeGreaterThan(3);
      const s = cropSummary(id);
      expect(s.tagline, id).not.toBe('');
      expect(s.facts.length, id).toBeGreaterThanOrEqual(3);
      expect(s.facts.length, id).toBeLessThanOrEqual(5);
    }
    for (const id of species) {
      expect(animalText(id).length, id).toBeGreaterThan(60);
      expect(animalFacts(id).length, id).toBeGreaterThan(3);
      const s = animalSummary(id);
      expect(s.facts.length, id).toBeGreaterThanOrEqual(3);
      expect(s.facts.length, id).toBeLessThanOrEqual(5);
    }
  });

  it('reads its facts from the game data', () => {
    for (const id of crops) expect(cropSummary(id).facts[0].value, id).toContain(formatWindow(CROPS[id].sowWindow));
    expect(text(cropFacts('fieldBeans'))).toMatch(/fixes its own/i);
    expect(text(cropFacts('catchCrop'))).toMatch(/never harvested/i);
    expect(text(cropFacts('potatoes'))).toMatch(/blight/i);
    expect(text(cropFacts('winterRapeseed'))).toMatch(/pollen beetles/i);
    expect(text(animalFacts('cow'))).toContain(SPECIES.cow.produce!.perDay.toString());
    expect(text(animalFacts('bees'))).not.toMatch(/Water/);
  });

  it('follows the farm: today’s prices, and what is still to learn', () => {
    const s = fresh();
    const ctx = { w: s.world, farm: s.farms.p1 };
    expect(cropSummary('potatoes', ctx).status?.value).toMatch(/^Learn /);
    expect(cropSummary('springBarley', ctx).status?.value).toMatch(/season/);
    expect(animalSummary('cow', ctx).status?.value).toMatch(/^Learn /);
    expect(cropSummary('springBarley').status).toBeUndefined();
  });

  it('gives harvest months that match when the crops ripen in the game', () => {
    for (const id of crops) {
      const months = cropHarvestMonths(id);
      if (CROPS[id].cover) {
        expect(months, id).toBeUndefined();
        continue;
      }
      expect(months, id).toBeDefined();
      if (CROPS[id].perennial) continue; // grass is cut all summer, never "ripe"
      const s = farm(7);
      grow(s, id);
      expect(inMonths(toDate(s.world.hour).month, months!), id).toBe(true);
    }
  }, 60_000);
});
