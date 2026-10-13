// The encyclopedia: what each crop and animal is, and how the game treats it. The facts are read
// from the sim's data so they follow balance changes; only the prose and the usual harvest months
// are written here.
import {
  BREAK_FAMILIES,
  BUILDINGS,
  COMMODITIES,
  CROPS,
  ECO_BONUS_PER_HA,
  HONEY,
  MACHINES,
  PASTURE_AU_PER_HA,
  SPECIES,
  WILDFLOWER_BONUS_PER_HA,
  WINTER_SHELTER,
  type CropFamily,
  type CropId,
  type Species,
} from '../sim/data';
import { BREAK_CROP_BONUS } from '../sim/crops';
import { formatWindow, inWindow, monthName, toDate, type MonthRange } from '../sim/calendar';
import { animalPrice, formatMoney, price } from '../sim/economy';
import { diseaseName, pestName, sensitivity } from '../sim/protection';
import { TREE, isUnlocked, unlockedBy } from '../sim/progress';
import type { Farm, World } from '../sim/state';

/** One entry: a crop or an animal. */
export type EntryRef = { kind: 'crop'; id: CropId } | { kind: 'animal'; id: Species };

/** One line of facts: "Sowing · 1 Sep – 31 Oct". */
export interface Fact {
  label: string;
  value: string;
  tone?: 'good' | 'warn';
}

/** The game, when one is open: prices then follow the market, and the farm says what is learned. */
export interface EncyclopediaCtx {
  w: World;
  farm: Farm;
}

/** A card's worth: a tagline and the few facts that matter most when choosing. */
export interface Summary {
  tagline: string;
  facts: Fact[];
  /** "In season now", "Learn Root crops in the farm book"… */
  status?: Fact;
}

interface CropLore {
  tagline: string;
  text: string;
  /** Months the crop is usually brought in; none for crops that are never harvested. */
  harvest?: MonthRange;
}

interface AnimalLore {
  text: string;
}

const CROP_LORE: Record<CropId, CropLore> = {
  winterWheat: {
    tagline: 'The big earner of Danish arable farms.',
    text: 'Sown in autumn, it sits green through the winter and races away in spring. It gives the most grain of the cereals, and a good sample goes to the mill as bread wheat. It likes good soil and does best after a break crop such as rapeseed or beans.',
    harvest: { from: 7, to: 8 },
  },
  springBarley: {
    tagline: 'Quick, easy spring cereal; the best goes for malting.',
    text: 'Denmark grows more barley than any other crop. Sown in spring and harvested the same summer, it fits almost any rotation and feeds pigs and cattle. A bright, even sample is sold to the maltings at a premium.',
    harvest: { from: 7, to: 8 },
  },
  oats: {
    tagline: 'A modest spring cereal that asks little of the soil.',
    text: 'Oats take less nitrogen than wheat or barley and cope with a cooler, wetter year. The grain feeds animals well, and they are a gentle choice when the soil needs a rest from heavier crops.',
    harvest: { from: 7, to: 8 },
  },
  winterRye: {
    tagline: 'Tough and frost-proof; the crop for poor, sandy land.',
    text: 'Rye is the grain of Danish rugbrød. It shrugs off hard frost, roots deep on light soil, smothers weeds and minds sour ground less than other cereals. It yields less than wheat on good land but more on poor.',
    harvest: { from: 7, to: 8 },
  },
  winterRapeseed: {
    tagline: 'Yellow fields in May and a valuable oilseed.',
    text: 'Sown in late summer, rapeseed flowers bright yellow in spring and is combined in early summer. The seed fetches a high price, and as a break crop it leaves the soil in good heart for the wheat that follows. Bees raise its yield; pollen beetles are the pest to watch.',
    harvest: { from: 6, to: 7 },
  },
  fieldBeans: {
    tagline: 'A pulse that makes its own nitrogen.',
    text: 'Field beans need almost no fertiliser: bacteria on their roots take nitrogen from the air, and some is left for the next crop. They are a good break in a cereal rotation and protein feed for animals. They want limed soil and can be weedy early on.',
    harvest: { from: 8, to: 9 },
  },
  potatoes: {
    tagline: 'Costly to plant, heavy to lift, and well paid.',
    text: 'Seed potatoes are dear and the crop needs a root harvester, but a hectare gives tonnes upon tonnes. Blight is the worry in a warm, wet summer. Potatoes break a cereal rotation and leave the soil loose and clean.',
    harvest: { from: 8, to: 9 },
  },
  sugarBeet: {
    tagline: 'Huge yields, delivered straight to the sugar factory.',
    text: 'Beet is drilled in spring and lifted late in autumn. It goes straight from the field to the factory, so it never takes up room in the store. Young beet are easily swamped by weeds and want well-limed soil.',
    harvest: { from: 10, to: 11 },
  },
  maize: {
    tagline: 'Chopped whole for silage; rich winter feed for cattle.',
    text: 'Maize is sown late, once the soil has warmed, and chopped green with a forage harvester in autumn. Cows milk better on maize silage. It counts as a cereal in the rotation and the young plants need keeping clean of weeds.',
    harvest: { from: 9, to: 10 },
  },
  grass: {
    tagline: 'Grass and clover: mow it for hay or graze it.',
    text: 'Once sown it stays for years. Mow it several times a summer for hay and silage, or fence it and let animals graze. The clover in the mix fixes nitrogen, so the soil grows richer every year it is down, ready for a cereal when it is ploughed up.',
    harvest: { from: 5, to: 9 },
  },
  catchCrop: {
    tagline: 'A green cover over winter that feeds the soil.',
    text: 'Sown after harvest, a catch crop holds on to the nitrogen that would otherwise wash out over winter. It is never harvested: plough it in before the next crop and the soil gets the goodness back. The longer it has grown, the more it gives.',
  },
  wildflowers: {
    tagline: 'A meadow for bees and butterflies, with a payment for nature.',
    text: 'Poppies, cornflowers and clover in bloom all summer. A wildflower meadow is never harvested, but it earns a biodiversity payment, rests the soil and gives bees plenty to forage, so hives nearby make more honey.',
  },
};

const ANIMAL_LORE: Record<Species, AnimalLore> = {
  cow: { text: 'Holstein and Jersey cows are the backbone of Danish farming. A dairy herd is hard work and costly to run, but the milk cheque comes every day. Cows graze in summer, want a roof in winter and milk best on maize silage.' },
  sheep: { text: 'Hardy, cheap to buy and happy on rough grass. Ewes lamb outdoors in spring, and the flock is shorn in early summer. A barn gives them shelter in winter, but they cope without.' },
  pig: { text: 'Free-range pigs live outdoors in huts, rooting up the ground as they go. They eat grain rather than grass, though they find half their food outdoors. Sows farrow all year round, so the herd grows steadily.' },
  beef: { text: 'Suckler cows raise their own calves on grass. They winter outside without fuss, calve in spring and the calves are weaned and sold in autumn. Less work and less money than dairy.' },
  hen: { text: 'Laying hens give eggs every day. Free-range eggs sell for more, but out on a field the hens need some grain and are at the mercy of the fox, so a henhouse keeps them safe.' },
  goat: { text: 'Dairy goats give rich milk for the cheese dairy. They browse and graze like sheep but, like cows, want a roof in winter. Kids are born in spring and most are sold.' },
  bees: { text: 'Hives stand out in the fields and need no fence, feed or water. The bees forage on flowering crops and meadows, raise the yield of rapeseed and beans, and give honey in August. Each autumn they need sugar to see them through the winter.' },
};

const FAMILY_NAME: Record<CropFamily, string> = {
  cereal: 'Cereal',
  oilseed: 'Oilseed',
  pulse: 'Pulse',
  root: 'Root crop',
  ley: 'Grass ley',
  cover: 'Cover crop',
};

/** "1.234 kr" for small amounts with decimals ("3,1 kr"). */
function kr(v: number): string {
  return `${v.toLocaleString('da-DK', { maximumFractionDigits: 2 })} kr`;
}

function num(v: number, digits = 1): string {
  return v.toLocaleString('da-DK', { maximumFractionDigits: digits });
}

/** "Aug" or "Sep – Oct". */
function months(r: MonthRange): string {
  const m = (x: number) => monthName(x).slice(0, 3);
  return r.from === r.to ? m(r.from) : `${m(r.from)} – ${m(r.to)}`;
}

/** The farm book node a crop or species needs, while this farm hasn't learned it. */
function lockedStatus(kind: 'crop' | 'species', id: string, ctx?: EncyclopediaCtx): Fact | undefined {
  const node = unlockedBy(kind, id);
  if (!node || (ctx && isUnlocked(ctx.farm, kind, id))) return undefined;
  return { label: 'Farm book', value: ctx ? `Learn ${TREE[node].name} first` : `Learned with ${TREE[node].name}`, tone: ctx ? 'warn' : undefined };
}

// ---------- crops ----------

/** The crop's market price per tonne: today's when a game is open. */
function cropPrice(id: CropId, ctx?: EncyclopediaCtx): number {
  const c = CROPS[id];
  return ctx ? price(ctx.w, c.product) : COMMODITIES[c.product].basePrice;
}

function cropYield(id: CropId, ctx?: EncyclopediaCtx): Fact {
  const c = CROPS[id];
  if (c.cover) return { label: 'Harvest', value: 'Never harvested: ploughed in to feed the soil' };
  const per = c.perennial ? ' a cut' : '';
  const value = Math.round(c.baseYield * cropPrice(id, ctx));
  return { label: 'Yield', value: `Up to ${num(c.baseYield)} t/ha${per}, about ${formatMoney(value)}/ha` };
}

function cropRotation(id: CropId): Fact {
  const c = CROPS[id];
  const bonus = Math.round((BREAK_CROP_BONUS - 1) * 100);
  if (c.cover) return { label: 'Rotation', value: 'Rests the soil between crops', tone: 'good' };
  if (BREAK_FAMILIES.has(c.family)) return { label: 'Rotation', value: `${FAMILY_NAME[c.family]}: a break crop, the next cereal yields ${bonus}% more`, tone: 'good' };
  return { label: 'Rotation', value: 'Cereal: yields less straight after another cereal', tone: 'warn' };
}

/** What the crop is most troubled by, or null if nothing stands out. */
function cropRisk(id: CropId): string | null {
  const c = CROPS[id];
  if (c.cover) return null;
  const names = { weeds: 'weeds', pests: pestName(id), disease: diseaseName(id) };
  const kinds = (['disease', 'pests', 'weeds'] as const).filter((k) => sensitivity(id, k) > 1).sort((a, b) => sensitivity(id, b) - sensitivity(id, a));
  if (kinds.length) return kinds.map((k) => names[k]).join(' and ');
  return null;
}

/** The crop's strengths, most telling first. */
function cropStrengths(id: CropId): string[] {
  const c = CROPS[id];
  const out: string[] = [];
  if (c.nFix) out.push('Fixes its own nitrogen');
  if (c.hardy) out.push('Shrugs off hard frost');
  if ((c.soilWeight ?? 0.45) < 0.3) out.push('Copes with poor soil');
  if (c.pollinated) out.push(`Bees raise the yield by up to ${Math.round(HONEY.pollination * 100)}%`);
  if (c.premiumName) out.push(`Good samples sell as ${c.premiumName}`);
  if (COMMODITIES[c.product].direct) out.push('Goes straight to the factory, no storage needed');
  if (c.perennial) out.push('Stays for years once sown');
  if (id === 'wildflowers') out.push(`${formatMoney(WILDFLOWER_BONUS_PER_HA)}/ha nature payment`);
  if (id === 'catchCrop') out.push(`${formatMoney(ECO_BONUS_PER_HA)}/ha eco-scheme payment`);
  return out;
}

function sowingStatus(id: CropId, ctx?: EncyclopediaCtx): Fact | undefined {
  const locked = lockedStatus('crop', id, ctx);
  if (locked || !ctx) return locked;
  const ok = inWindow(toDate(ctx.w.hour).dayOfYear, CROPS[id].sowWindow);
  return ok ? { label: 'Now', value: 'In season: sow now', tone: 'good' } : { label: 'Now', value: 'Out of season: a sowing now gives a much smaller harvest', tone: 'warn' };
}

/** Everything the encyclopedia says about a crop, for its page. */
export function cropFacts(id: CropId, ctx?: EncyclopediaCtx): Fact[] {
  const c = CROPS[id];
  const lore = CROP_LORE[id];
  const out: Fact[] = [{ label: 'Sowing', value: formatWindow(c.sowWindow) }];
  if (lore.harvest) out.push({ label: c.perennial ? 'Cut' : 'Harvest', value: `Usually ${months(lore.harvest)}` });
  if (!c.cover) out.push({ label: 'Growing', value: `About ${c.growDays} growing days${c.sowWindow.from > 200 ? ', resting over winter' : ''}` });
  out.push(cropYield(id, ctx));
  if (!c.cover) {
    const com = COMMODITIES[c.product];
    out.push({ label: 'Sold as', value: `${com.name}, ${formatMoney(cropPrice(id, ctx))}/t${ctx ? ' today' : ''}` });
    out.push({ label: 'Harvested with', value: MACHINES[c.harvestWith].name });
  }
  out.push({ label: 'Seed', value: `${formatMoney(c.seedCostPerHa)}/ha` });
  out.push(cropRotation(id));
  if (c.nFix) out.push({ label: 'Nitrogen', value: 'Fixes its own and leaves some for the next crop', tone: 'good' });
  else if (c.nUse > 0) out.push({ label: 'Nitrogen', value: c.nUse >= 0.35 ? 'Hungry: takes a lot out of the soil' : c.nUse >= 0.25 ? 'Takes a fair amount' : 'Takes little' });
  const soil = (c.soilWeight ?? 0.45) < 0.3 ? 'Copes with poor soil' : 'Does best on good soil';
  const lime = (c.limeSense ?? 0.25) >= 0.5 ? ', and wants limed soil' : (c.limeSense ?? 0.25) < 0.2 ? ', and minds sour soil little' : '';
  if (!c.cover) out.push({ label: 'Soil', value: soil + lime });
  if (c.hardy) out.push({ label: 'Frost', value: 'Hardy: shrugs off hard frost when young', tone: 'good' });
  const risk = cropRisk(id);
  if (risk) out.push({ label: 'Watch for', value: risk[0].toUpperCase() + risk.slice(1), tone: 'warn' });
  else if (!c.cover && (['weeds', 'pests', 'disease'] as const).every((k) => sensitivity(id, k) <= 1)) {
    const calm = (['weeds', 'disease', 'pests'] as const).filter((k) => sensitivity(id, k) < 1);
    out.push({ label: 'Watch for', value: calm.length ? `Little troubled by ${calm.map((k) => (k === 'pests' ? pestName(id) : k === 'disease' ? diseaseName(id) : k)).join(' or ')}` : `Average ${pestName(id)}, ${diseaseName(id)} and weeds` });
  }
  if (c.pollinated) out.push({ label: 'Bees', value: `Hives nearby raise the yield by up to ${Math.round(HONEY.pollination * 100)}%`, tone: 'good' });
  if (c.premiumName) out.push({ label: 'Quality', value: `Good samples sell as ${c.premiumName}` });
  if (id === 'grass') out.push({ label: 'Grazing', value: `Carries ${PASTURE_AU_PER_HA} cows (or ${Math.round(PASTURE_AU_PER_HA / SPECIES.sheep.au)} sheep) per ha; ${formatMoney(ECO_BONUS_PER_HA)}/ha eco-scheme payment` });
  if (id === 'catchCrop') out.push({ label: 'Support', value: `${formatMoney(ECO_BONUS_PER_HA)}/ha eco-scheme payment on 1 December` });
  if (id === 'wildflowers') out.push({ label: 'Support', value: `${formatMoney(WILDFLOWER_BONUS_PER_HA)}/ha biodiversity payment on 1 December`, tone: 'good' });
  const locked = lockedStatus('crop', id, ctx);
  if (locked) out.push(locked);
  return out;
}

/** The essentials for a crop's hover card. */
export function cropSummary(id: CropId, ctx?: EncyclopediaCtx): Summary {
  const c = CROPS[id];
  const lore = CROP_LORE[id];
  const facts: Fact[] = [{ label: 'Sowing', value: formatWindow(c.sowWindow) + (lore.harvest ? `, ${c.perennial ? 'cut' : 'harvest'} ${months(lore.harvest)}` : '') }, cropYield(id, ctx), cropRotation(id)];
  const risk = cropRisk(id);
  if (risk) facts.push({ label: 'Watch for', value: risk[0].toUpperCase() + risk.slice(1), tone: 'warn' });
  const strength = cropStrengths(id)[0];
  if (strength) facts.push({ label: 'Good to know', value: strength, tone: 'good' });
  return { tagline: lore.tagline, facts: facts.slice(0, 5), status: sowingStatus(id, ctx) };
}

/** The crop's page text. */
export function cropText(id: CropId): string {
  return CROP_LORE[id].text;
}

/** Months the crop is usually harvested (or cut), if it is. */
export function cropHarvestMonths(id: CropId): MonthRange | undefined {
  return CROP_LORE[id].harvest;
}

// ---------- animals ----------

/** Buy price: today's when a game is open. */
function animalBuy(sp: Species, ctx?: EncyclopediaCtx): number {
  return ctx ? animalPrice(ctx.w, sp, 'buy') : SPECIES[sp].buyPrice;
}

/** What one animal (or hive) brings in. */
function animalGives(sp: Species): Fact {
  const s = SPECIES[sp];
  if (s.produce) {
    const p = s.produce;
    const unit = p.milk ? 'L' : 'eggs';
    const net = (p.price - p.costPerUnit) * p.perDay;
    const what = p.milk ? `${num(p.perDay)} L of milk` : `${num(p.perDay)} eggs`;
    return { label: 'Gives', value: `${what} a day at ${kr(p.price)}/${p.milk ? 'L' : 'egg'}, about ${kr(Math.round(net * 100) / 100)} a day each after costs${unit === 'eggs' && p.outdoorPremium ? `; free-range eggs fetch ${Math.round((p.outdoorPremium - 1) * 100)}% more` : ''}` };
  }
  if (s.wool) return { label: 'Gives', value: `Lambs, and ${s.wool.kgPerHead} kg of wool each in ${monthName(s.wool.month)} at ${kr(s.wool.price)}/kg` };
  if (s.weaners) return { label: 'Gives', value: `A calf each spring, sold as a weaner in ${monthName(s.weaners.weanMonth)} for about ${formatMoney(s.weaners.price)}` };
  if (sp === 'bees') return { label: 'Gives', value: `${HONEY.base}–${HONEY.base + HONEY.perForage} kg of honey a hive in August at ${kr(HONEY.price)}/kg, more with flowers about` };
  return { label: 'Gives', value: 'Piglets to sell, all year round' };
}

function animalFeed(sp: Species): Fact {
  const s = SPECIES[sp];
  const kg = num(s.feedPerDay * 1000, s.feedPerDay < 0.001 ? 2 : 1);
  if (s.feed === 'none') return { label: 'Feed', value: `Find their own; ${HONEY.winterFeed} kr of sugar a hive each October` };
  if (s.grazes) return { label: 'Feed', value: `Grazes grass; ${kg} kg of hay or silage a day when housed or the grass runs short, carted out to them on a field` };
  const share = s.outdoorFeedShare ?? 1;
  return { label: 'Feed', value: `${kg} kg of grain a day${share < 1 ? `, ${Math.round(share * 100)}% of that out on a field` : ''}, carted out to them on a field` };
}

function animalKeep(sp: Species): Fact {
  const s = SPECIES[sp];
  if (!s.housedIn) return { label: 'Keeping', value: `On any field, no fence needed, up to ${HONEY.hivesPerHa} hives per ha` };
  const shelter = WINTER_SHELTER.map((b) => BUILDINGS[b].name.toLowerCase()).join(' or ');
  const house = BUILDINGS[s.housedIn].name.toLowerCase();
  return {
    label: 'Keeping',
    value: `A fenced field with water, or a ${house}${s.winterShelter ? `; needs a roof in winter (housed, or a ${shelter} on its field)` : ''}`,
    tone: s.winterShelter ? 'warn' : undefined,
  };
}

function animalYoung(sp: Species): Fact | null {
  const s = SPECIES[sp];
  if (s.births) {
    const b = s.births;
    const when = b.month ? `in ${monthName(b.month)}` : 'all year round';
    const kept = b.keptShare !== undefined ? `; ${Math.round(b.keptShare * 100)}% ${b.stay ?? 'stay'}, the rest are sold` : '';
    return { label: 'Young', value: `${b.young[0].toUpperCase()}${b.young.slice(1)} ${when}${kept}` };
  }
  if (s.weaners) return { label: 'Young', value: `Calves at foot from ${monthName(s.weaners.month)}, weaned and sold in ${monthName(s.weaners.weanMonth)}` };
  if (sp === 'bees') return { label: 'Swarms', value: `About ${Math.round(HONEY.swarm * 100)}% of healthy hives swarm into a new colony in May` };
  return null;
}

/** Everything the encyclopedia says about an animal, for its page. */
export function animalFacts(sp: Species, ctx?: EncyclopediaCtx): Fact[] {
  const s = SPECIES[sp];
  const out: Fact[] = [
    { label: 'Price', value: `${formatMoney(animalBuy(sp, ctx))} to buy, ${formatMoney(ctx ? animalPrice(ctx.w, sp, 'sell') : s.sellPrice)} when sold${ctx ? ' (today)' : ''}` },
    animalGives(sp),
  ];
  const young = animalYoung(sp);
  if (young) out.push(young);
  out.push(animalFeed(sp), animalKeep(sp));
  if (s.grazes) out.push({ label: 'Pasture', value: `${num(PASTURE_AU_PER_HA / s.au)} per ha of grass` });
  if (sp !== 'bees') out.push({ label: 'Water', value: 'Out on a field they need a trough or natural water; refill troughs every few weeks, or drill a well', tone: 'warn' });
  if (s.manurePerDay > 0) out.push({ label: 'Manure', value: `${num(s.manurePerDay * 1000, 1)} kg a day: stored when housed, spread on the pasture outdoors; ${num(s.beddingPerDay * 1000, 2)} kg of straw bedding indoors` });
  if (sp === 'bees') out.push({ label: 'Pollination', value: `Raise the yield of rapeseed and beans nearby by up to ${Math.round(HONEY.pollination * 100)}%`, tone: 'good' });
  const locked = lockedStatus('species', sp, ctx);
  if (locked) out.push(locked);
  return out;
}

/** One line on what an animal is good for, for its shop tile and hover card. */
export function animalTagline(sp: Species): string {
  const s = SPECIES[sp];
  switch (sp) {
    case 'cow':
      return `~${s.produce!.perDay} L of milk a day at ${kr(s.produce!.price)}/L, minus ${kr(s.produce!.costPerUnit)}/L running costs. Calves in April.`;
    case 'sheep':
      return `Easy keepers. Lambs in ${monthName(s.births!.month!)}, wool sold every ${monthName(s.wool!.month)}.`;
    case 'pig':
      return 'Piglets all year round. Need grain feed, even outdoors.';
    case 'beef':
      return `Hardy suckler cows that winter outside. Calves in ${monthName(s.weaners!.month)}, sold as weaners in ${monthName(s.weaners!.weanMonth)} for about ${formatMoney(s.weaners!.price)} each.`;
    case 'hen':
      return `Eggs every day at ${kr(s.produce!.price)} each, more if they range free. Need grain, and a henhouse keeps the fox out.`;
    case 'goat':
      return `~${num(s.produce!.perDay)} L a day for the cheese dairy at ${kr(s.produce!.price)}/L. Kids in ${monthName(s.births!.month!)}; winter them in the barn.`;
    case 'bees':
      return `No fence needed: set hives on any field, up to ${HONEY.hivesPerHa} per ha. Honey in August, more with flowers about.`;
  }
}

/** The essentials for an animal's hover card. */
export function animalSummary(sp: Species, ctx?: EncyclopediaCtx): Summary {
  const facts: Fact[] = [{ label: 'Price', value: `${formatMoney(animalBuy(sp, ctx))} each` }, animalGives(sp), animalFeed(sp), animalKeep(sp)];
  const young = animalYoung(sp);
  if (young) facts.push(young);
  return { tagline: animalTagline(sp), facts: facts.slice(0, 5), status: lockedStatus('species', sp, ctx) };
}

/** The animal's page text. */
export function animalText(sp: Species): string {
  return ANIMAL_LORE[sp].text;
}
