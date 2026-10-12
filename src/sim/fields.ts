// Taking on a field: the state it starts in, shared by the player and the neighbours.
import type { CropId } from './data';
import { landPrice } from './economy';
import { initialLime, initialNitrogen, initialStatus, realCropId } from './crops';
import type { FieldInfo, FieldState } from './state';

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
