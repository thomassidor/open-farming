// Taking on a field: the state it starts in, shared by the player and the neighbours.
import type { CropId } from './data';
import { landPrice } from './economy';
import { initialLime, initialNitrogen, initialStatus, realCropId } from './crops';
import { farmIds, type FieldInfo, type FieldState, type GameState } from './state';

/** A newly acquired field, starting from what really grows there. */
export function makeField(info: FieldInfo, tenure: FieldState['tenure']): FieldState {
  return {
    id: info.id,
    tenure,
    ha: info.ha,
    soil: info.soil,
    perimeterM: info.perimeterM,
    value: landPrice(info.ha, info.soil),
    fenced: false,
    naturalWater: !!info.water,
    hedge: null,
    ...initialStatus(info.realCrop),
    health: 1,
    sowFactor: 1,
    rotation: 1,
    nitrogen: initialNitrogen(info.soil),
    history: pastCrops(info.realCrop),
    ripeDays: 0,
    lime: initialLime(info.soil),
    weeds: 0,
    pests: 0,
    disease: 0,
    damage: 0,
    jobId: null,
  };
}

/** This year's real crop has just been harvested, so it counts for the rotation. Grass is still there. */
export function pastCrops(realCrop: string): CropId[] {
  const c = realCropId(realCrop);
  return c && c !== 'grass' ? [c] : [];
}

/**
 * Bring the region's static facts about every farmed field up to date (natural water, so far). A
 * loaded save may come from before a fact was recorded, and the migration has no region to ask.
 */
export function refreshFieldFacts(s: GameState, info: (fieldId: string) => FieldInfo | undefined) {
  for (const id of farmIds(s)) {
    for (const f of Object.values(s.farms[id].fields)) {
      const i = info(f.id);
      if (i) f.naturalWater = !!i.water;
    }
  }
}
