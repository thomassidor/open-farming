import { useState, type ReactNode } from 'react';
import { BUILDINGS, COMMODITIES, CROPS, ECONOMY, FEED, GRASS, HEDGE, HOEING, LIME, N_LOW, N_MAX, PRESSURE, SPRAYS, SPREADS, STRAW_PER_HA, type CropId, type JobKind, type SprayProduct, type SpreadSource } from '../sim/data';
import { fieldPrice, hedgeBlocker, hedgeCost, hedgeRemovalCost } from '../sim/rules';
import { annualLease, fenceCost, formatMoney, landPrice } from '../sim/economy';
import { diseaseName, exposed, needsCare, pestName, pressureLabel, sprayBlocker } from '../sim/protection';
import { effectiveHa, expectedYield, hedgeHa, leavesStraw, stageLabel } from '../sim/crops';
import { feedDelivery, jobBlocker, manureNeeded, missingCrew, quoteJob, type JobOpts } from '../sim/work';
import { feedDaysLeft, feedStock, fieldRation, hasWell, troughLevel, waterDaysLeft, type FeedPlan } from '../sim/provisions';
import { JOB_LABEL } from '../sim/labels';
import { formatWindow, inWindow, toDate } from '../sim/calendar';
import { fieldLabel } from '../sim/query';
import { animalUnits, grazersOn, herdsAt, waterCapacity } from '../sim/animals';
import { pastureNotes, progressOf, rotationNote, sprayChoice, spreadChoice, spreadUsable } from '../sim/advice';
import { absDay, farmPlan, shortDay } from '../sim/planning';
import { fertilityLabel, herdLabel, limeLabel } from '../sim/labels';
import { ownerOf, type Farm, type FieldInfo, type FieldState, type World } from '../sim/state';
import { formatLitre, spotPrice, type FuelPlan } from '../sim/fuel';
import { TEMPER_LABEL } from '../sim/rivals';
import { RIVAL_COLOURS, cropAsset, patternId } from '../assets';
import { useGame, useStore, type GameView } from './store';
import { HerdLine, PastureMeters, PastureNoteLines, QueueList, SeasonStrip } from './fieldUi';
import { Choice, ConfirmButton, HERD_HEALTH_OK, HoverCard, LevelBar, Section, SoilBar, TextureSwatch, openFarmBook, t1 } from './ui';
import { AboutLink, CropCard } from './encyclopediaUi';
import { isUnlocked, unlockedBy } from '../sim/progress';

// Top to bottom the pane follows the order a player thinks in: where is the field in the season,
// how is the crop, what can I do next, the land and soil under it, who grazes it, and finally
// letting it go. On land you don't farm, the land itself leads: that's what you're judging.
// A field holds either a crop or grazing animals, never both (the sim refuses it), so a field
// with animals on it is shown as a pasture: the animals lead, and the crop year steps back.

export function FieldPanel() {
  const g = useGame();
  const { farm } = g;
  const region = useStore((s) => s.region)!;
  const id = useStore((s) => s.selectedFieldId);
  if (!id) return null;
  const info = region.info.get(id);
  if (!info) return null;
  const f = farm.fields[id];
  const rival = f ? undefined : ownerOf(g.s, id);
  const close = () => useStore.getState().selectField(null);
  const pasture = !!f && grazersOn(farm, f.id).length > 0;

  return (
    <aside className={`side card field-panel ${f ? (pasture ? 'pasture' : 'crop') : ''}`}>
      {/* Sticky, so the field's state stays in view while scrolling through the options. */}
      <header className="field-head">
        <button className="close" onClick={close} aria-label="Close">
          ×
        </button>
        <h2>
          {f ? (id === farm.homeFieldId ? 'Home field' : f.tenure === 'owned' ? 'Your field' : 'Leased field') : rival ? `${rival.name}’s field` : 'Field for sale'}
          <span className="muted"> · {fieldLabel(id)}</span>
        </h2>
        {f && (pasture ? <PastureProgress g={g} f={f} /> : <FieldProgress g={g} f={f} />)}
      </header>
      {!f && <LandFacts g={g} info={info} />}
      {f ? <OwnedField g={g} f={f} info={info} /> : rival ? <RivalField r={rival} f={rival.fields[id]} /> : <ForSale g={g} info={info} />}
    </aside>
  );
}

/** Land you don't farm: size, soil and what really grows here. */
function LandFacts({ g, info }: { g: GameView; info: FieldInfo }) {
  return (
    <div className="land">
      <LandRows g={g} info={info} />
    </div>
  );
}

/** The land itself: size, soil quality and what really grows here. Doesn't change during play. */
function LandRows({ g, info, f }: { g: GameView; info: FieldInfo; f?: FieldState }) {
  const { farm } = g;
  const used = f ? f.ha - effectiveHa(farm, f) : 0;
  const hedge = f ? hedgeHa(f) / 2 : 0;
  const what = hedge > 0.005 ? (used - hedge > 0.005 ? 'under buildings and hedge' : 'under hedge') : 'under buildings';
  return (
    <>
      <div className="kv">
        <span>Size</span>
        <span>
          {info.ha.toFixed(1)} ha{used > 0.005 && <span className="muted small"> · {used.toFixed(2)} ha {what}</span>}
        </span>
      </div>
      <div className="kv">
        <span>Soil</span>
        <SoilBar soil={info.soil} />
      </div>
      <div className="kv">
        <span>Real crop 2026</span>
        <span className="small">
          {info.realCrop || '—'}
        </span>
      </div>
    </>
  );
}

/** A neighbour's field: what they grow, and that it isn't for sale. */
function RivalField({ r, f }: { r: Farm; f: FieldState }) {
  const work = r.controller.kind === 'npc' ? r.controller.work[f.id] : undefined;
  const who = r.controller.kind === 'npc' ? `a ${TEMPER_LABEL[r.controller.temper]} farmer` : 'another player';
  return (
    <Section title="Neighbour’s land">
      <p>
        <span className="rival-dot" style={{ background: RIVAL_COLOURS[r.colour] }} /> {r.name}, {who},{' '}
        {f.tenure === 'owned' ? (r.homeFieldId === f.id ? 'farms from here.' : 'owns this field.') : 'leases this field.'}
      </p>
      <dl className="facts small">
        <dt>Growing</dt>
        <dd>
          {f.crop ? CROPS[f.crop].name : 'Nothing yet'} · {stageLabel(f)}
        </dd>
        {work && (
          <>
            <dt>Under way</dt>
            <dd>{work.kind === 'sow' ? `Sowing ${CROPS[work.crop!].name.toLowerCase()}` : 'Harvest booked'}</dd>
          </>
        )}
        {(f.status === 'growing' || f.status === 'ripe') && (
          <>
            <dt>Looks like</dt>
            <dd>≈ {t1(expectedYield(r, f))} t</dd>
          </>
        )}
      </dl>
      <p className="muted small">Not for sale. If {r.name} ever lets it go, you’ll hear about it.</p>
    </Section>
  );
}

function ForSale({ g, info }: { g: GameView; info: FieldInfo }) {
  const { w, farm } = g;
  const send = useStore((s) => s.send);
  const price = fieldPrice(w, farm, info);
  const full = landPrice(info.ha, info.soil);
  return (
    <Section title="Take on this field">
      {price < full && <p className="good small">A neighbour is retiring, so land is {Math.round((1 - price / full) * 100)}% cheaper right now.</p>}
      <div className="choices">
        <Choice
          label="Buy"
          detail="Yours to keep, or sell later"
          price={formatMoney(price)}
          primary
          cost={price}
          onClick={() => send({ type: 'buyField', fieldId: info.id })}
        />
        <Choice label="Lease" detail="Paid yearly, hand back any time" price={`${formatMoney(annualLease(full))} / year`} onClick={() => send({ type: 'leaseField', fieldId: info.id })} />
      </div>
      {farm.money < price && <p className="muted small">You can borrow money from the bank in Finance.</p>}
    </Section>
  );
}

function OwnedField({ g, f, info }: { g: GameView; f: FieldState; info: FieldInfo }) {
  const { farm } = g;
  const send = useStore((s) => s.send);
  const pasture = grazersOn(farm, f.id).length > 0;
  return (
    <>
      {pasture ? (
        <>
          <Grazing g={g} f={f} />
          {/* While work runs, the header says who is doing what. */}
          {!f.jobId && <Work g={g} f={f} />}
        </>
      ) : (
        <>
          <Crop g={g} f={f} />
          {!f.jobId && <Work g={g} f={f} />}
        </>
      )}
      {f.jobId && <NextWork g={g} f={f} />}
      <Queued g={g} f={f} />
      <Soil g={g} f={f} info={info} />
      {!pasture && <Grazing g={g} f={f} />}
      <Shelterbelt g={g} f={f} />
      {f.id !== farm.homeFieldId && (
        <footer className="panel-foot">
          <ConfirmButton
            onConfirm={() => send({ type: 'releaseField', fieldId: f.id })}
            title={f.tenure === 'owned' ? `Sell for ${Math.round(ECONOMY.sellFieldFactor * 100)}% of its value` : 'Hand the field back'}
            confirm={f.tenure === 'owned' ? `Sure? Sell for ${formatMoney(f.value * ECONOMY.sellFieldFactor)}` : 'Sure? Hand it back'}
          >
            {f.tenure === 'owned' ? `Sell field · ${formatMoney(f.value * ECONOMY.sellFieldFactor)}` : 'End lease'}
          </ConfirmButton>
        </footer>
      )}
    </>
  );
}

/** Always-visible state of the field: which step it is at, and how far along. */
function FieldProgress({ g, f }: { g: GameView; f: FieldState }) {
  const { w, farm } = g;
  const { steps, text, wait } = progressOf(w, farm, f);
  return (
    <div className="field-progress">
      <SeasonStrip steps={steps} />
      <div className="field-state">
        <span className="icon-line">
          <TextureSwatch id={patternId(f)} size={16} title="How the field looks now" />
          {text}
        </span>
      </div>
      {wait && <div className="muted small">{wait}</div>}
    </div>
  );
}

/** A pasture's header: who grazes it, how the grass and the animals are doing, and any work under way. */
function PastureProgress({ g, f }: { g: GameView; f: FieldState }) {
  const { w, farm } = g;
  const work = f.jobId ? progressOf(w, farm, f) : null;
  return (
    <div className="field-progress pasture-progress">
      <div className="field-state">
        <HerdLine farm={farm} f={f} size={22} />
      </div>
      <PastureMeters farm={farm} f={f} />
      <PastureNoteLines notes={pastureNotes(w, farm, f)} />
      {work && <div className="small">{work.text}</div>}
      {work?.wait && <div className="muted small">{work.wait}</div>}
    </div>
  );
}

/**
 * The crop on the field: how it is doing, what it should give, and the weeds, pests and disease
 * on it with what can be done about them. Bare ground and grass have nothing more to say than the header.
 */
function Crop({ g, f }: { g: GameView; f: FieldState }) {
  const { farm } = g;
  if (f.status !== 'growing' && f.status !== 'ripe') return null;
  const crop = f.crop ? CROPS[f.crop] : null;
  return (
    <Section title={crop?.name ?? 'Crop'}>
      <div className="kv">
        <span>Health</span>
        <LevelBar value={f.health} warnBelow={0.75} text={`${Math.round(f.health * 100)}%`} />
      </div>
      <div className="kv">
        <span>Harvest</span>
        <span>≈ {t1(expectedYield(farm, f))} t expected</span>
      </div>
      {f.damage > 0.005 && <p className="muted small">About {Math.round(f.damage * 100)}% of it lost to weeds, pests and disease so far.</p>}
      <CropCare g={g} f={f} />
    </Section>
  );
}

/** The next field work, in the order it should be done. */
function Work({ g, f }: { g: GameView; f: FieldState }) {
  const { farm } = g;
  switch (f.status) {
    case 'ripe':
      return (
        <Section title="Next step">
          <HarvestTask g={g} f={f} />
        </Section>
      );
    case 'grass':
      if (grazersOn(farm, f.id).length) {
        return (
          <Section title="Field work">
            <p className="muted small">Nothing to do while the animals graze here.</p>
            <details className="more">
              <summary>Other work…</summary>
              <Task g={g} f={f} kind="mow" hint="Cuts the grass for hay, taking what the animals would graze." />
              <Task g={g} f={f} kind="plow" title="Plough up" hint="Turns the grass under so you can sow something else." />
            </details>
          </Section>
        );
      }
      return (
        <Section title={f.growth >= GRASS.mowFrom ? 'Next step' : 'Field work'}>
          {f.growth >= GRASS.mowFrom ? (
            <Task g={g} f={f} kind="mow" hint={`Cut the grass for about ${t1(expectedYield(farm, f))} t of hay. It grows back.`} />
          ) : (
            <p className="muted small">Nothing to do for now. The grass is growing back.</p>
          )}
          {/* Grass can stay for years, so changing crop is tucked away rather than offered as a step. */}
          <details className="more">
            <summary>Change crop…</summary>
            <Task g={g} f={f} kind="plow" title="Plough up" hint="Turns the grass under so you can sow something else." />
          </details>
        </Section>
      );
    case 'stubble':
      if (grazersOn(farm, f.id).length) {
        // Ploughing is blocked with animals on the field; grass is the one thing worth sowing.
        return (
          <Section title="Next step">
            <p className="muted small">The animals have nothing to graze here, so they need feed carted out to them. Sow grass for them.</p>
            <SowTask g={g} f={f} />
            <p className="muted small">To plough, move the animals off first.</p>
          </Section>
        );
      }
      return (
        <Section title="Next step">
          <Task g={g} f={f} kind="plow" hint="Turns in the stubble. Crops sown after ploughing give a better harvest." />
          <div className="or">or sow straight into the stubble</div>
          <SowTask g={g} f={f} />
        </Section>
      );
    case 'plowed':
      return (
        <Section title="Next step">
          <SowTask g={g} f={f} />
        </Section>
      );
    case 'growing':
      if (f.crop && CROPS[f.crop].cover) {
        return (
          <Section title="Next step">
            <Task
              g={g}
              f={f}
              kind="plow"
              title="Plough in"
              hint="Turns the catch crop under before sowing. The longer it has grown, the more nitrogen it gives back."
            />
          </Section>
        );
      }
      return null;
    default:
      return null;
  }
}

/** While work runs on the field, the step after it can be queued for your own machines: sowing after ploughing, ploughing after the harvest. */
function NextWork({ g, f }: { g: GameView; f: FieldState }) {
  const job = f.jobId ? g.farm.jobs[f.jobId] : null;
  if (!job) return null;
  const perennial = !!f.crop && !!CROPS[f.crop].perennial;
  if (job.kind === 'plow') {
    return (
      <Section title="After the ploughing">
        <SowTask g={g} f={f} after />
      </Section>
    );
  }
  if (job.kind === 'harvest' && !perennial) {
    return (
      <Section title="After the harvest">
        <Task g={g} f={f} kind="plow" after hint="Turns in the stubble once the crop is in." />
      </Section>
    );
  }
  return null;
}

/** Work queued on this field for your own machines. */
function Queued({ g, f }: { g: GameView; f: FieldState }) {
  if (!g.farm.queue?.some((q) => q.fieldId === f.id)) return null;
  return (
    <Section title="Queued for your machines">
      <QueueList w={g.w} farm={g.farm} fieldId={f.id} />
    </Section>
  );
}

/** Weeds, pests and disease on a growing crop, and what can be done about them: part of the crop's section. */
function CropCare({ g, f }: { g: GameView; f: FieldState }) {
  if (!exposed(f)) return null;
  const crop = f.crop!;
  const rows: { label: string; value: number }[] = [
    { label: 'Weeds', value: f.weeds },
    { label: capital(pestName(crop)), value: f.pests },
    { label: capital(diseaseName(crop)), value: f.disease },
  ];
  return (
    <>
      {rows.map((r) => (
        <div className="kv" key={r.label}>
          <span>{r.label}</span>
          <LevelBar value={r.value} warnAbove={PRESSURE.careAt} text={pressureLabel(r.value)} />
        </div>
      ))}
      {!f.jobId && (
        <details className="more" open={needsCare(f)}>
          <summary>Treat the crop…</summary>
          <SprayTask g={g} f={f} />
          {f.growth < HOEING.untilGrowth && (
            <Task g={g} f={f} kind="weed" hint={`Cuts out about ${Math.round((1 - HOEING.leaves) * 100)}% of the weeds between the rows. Fine for organic farms; only while the crop is small.`} />
          )}
        </details>
      )}
    </>
  );
}

const capital = (x: string) => x[0].toUpperCase() + x.slice(1);
const lowerFirst = (x = '') => x && x[0].toLowerCase() + x.slice(1);

const SPRAY_HINT: Record<SprayProduct, string> = {
  herbicide: 'Clears most of the weeds while the crop is still small.',
  insecticide: 'Clears the insect pests.',
  fungicide: 'Stops the disease. It can come back in damp weather.',
  biocontrol: 'Releases ladybirds and other helpers that eat most of the pests. Fine for organic farms.',
};

/** Spray the crop: the product that deals with its worst trouble is picked first. */
function SprayTask({ g, f }: { g: GameView; f: FieldState }) {
  const { w, farm } = g;
  const [picked, setPicked] = useState<SprayProduct | null>(null);
  const products = Object.keys(SPRAYS) as SprayProduct[];
  const product = sprayChoice(w, farm, f, picked);
  return (
    <Task g={g} f={f} kind="spray" opts={{ product }} title={product === 'biocontrol' ? 'Release ladybirds' : `Spray ${SPRAYS[product].name.toLowerCase()}`} hint={SPRAY_HINT[product]}>
      <div className="crop-chips">
        {products.map((p) => (
          <button key={p} className={`chip ${p === product ? 'on' : ''}`} disabled={!!sprayBlocker(w, farm, f, p)} title={sprayBlocker(w, farm, f, p) ?? ''} onClick={() => setPicked(p)}>
            {SPRAYS[p].name}
          </button>
        ))}
      </div>
    </Task>
  );
}

/** The land and its soil: size and soil quality, which don't change, then fertility, lime, what grew here before, and fertilising. */
function Soil({ g, f, info }: { g: GameView; f: FieldState; info: FieldInfo }) {
  const { w, farm } = g;
  const low = f.nitrogen < N_LOW;
  const blocked = f.jobId ? null : jobBlocker(w, farm, f, 'spread');
  return (
    <Section title="Land & soil">
      <LandRows g={g} info={info} f={f} />
      <div className="kv">
        <span>Fertility</span>
        <LevelBar value={f.nitrogen} max={N_MAX} warnBelow={N_LOW} text={fertilityLabel(f.nitrogen)} />
      </div>
      <div className="kv">
        <span>Lime</span>
        <LevelBar value={f.lime} warnBelow={LIME.good} text={limeLabel(f.lime)} />
      </div>
      {f.history.length > 0 && (
        <p className="muted small">Grown here before: {f.history.map((c) => CROPS[c].name.toLowerCase()).join(' → ')}</p>
      )}
      {!f.jobId &&
        (blocked ? (
          <p className="muted small">{blocked}</p>
        ) : (
          <details className="more" open={low || f.lime < LIME.good}>
            <summary>Fertilise or lime…</summary>
            <SpreadTask g={g} f={f} />
          </details>
        ))}
    </Section>
  );
}

/** Spread fertiliser, poultry pellets, your own manure (when the stores have enough), or lime. */
function SpreadTask({ g, f }: { g: GameView; f: FieldState }) {
  const { w, farm } = g;
  const need = manureNeeded(farm, f);
  const usable = (s: SpreadSource) => spreadUsable(w, farm, f, s);
  const [picked, setPicked] = useState<SpreadSource | null>(null);
  const source = spreadChoice(w, farm, f, picked);
  const pct = (n: number) => `${Math.round((n / N_MAX) * 100)}%`;
  const hint: Record<SpreadSource, string> = {
    fertiliser: `Mineral fertiliser lifts fertility by about ${pct(SPREADS.fertiliser.n)}, and sours the soil a little. Clover, catch crops, manure and a good rotation feed the soil for free.`,
    pellets: `Pelleted poultry manure lifts fertility by about ${pct(SPREADS.pellets.n)}. Allowed on organic farms.`,
    manure: `Uses ${Math.ceil(need)} t of your ${Math.floor(farm.manure)} t of manure and lifts fertility by about ${pct(SPREADS.manure.n)}.`,
    lime: `Ground limestone sweetens sour soil for years. Beans and beet suffer most on sour soil.`,
  };
  const chips: SpreadSource[] = ['fertiliser', 'pellets', 'manure', 'lime'];
  return (
    <Task g={g} f={f} kind="spread" opts={{ source }} title={`Spread ${SPREADS[source].name.toLowerCase()}`} hint={hint[source]}>
      <div className="crop-chips">
        {chips.map((c) => (
          <button
            key={c}
            className={`chip ${c === source ? 'on' : ''}`}
            disabled={!usable(c)}
            onClick={() => setPicked(c)}
            title={usable(c) ? '' : c === 'manure' ? `Needs ${Math.ceil(need)} t` : 'Not allowed on an organic farm'}
          >
            {c === 'manure' ? `Manure · ${Math.floor(farm.manure)} t` : SPREADS[c].name}
          </button>
        ))}
      </div>
    </Task>
  );
}

/** Harvest, with the option to bale the straw behind the combine. */
function HarvestTask({ g, f }: { g: GameView; f: FieldState }) {
  const { farm } = g;
  const straw = leavesStraw(f.crop);
  const [bale, setBale] = useState(false);
  return (
    <Task
      g={g}
      f={f}
      kind="harvest"
      opts={{ bale: straw && bale }}
      hint={f.crop && COMMODITIES[CROPS[f.crop].product].direct ? 'Lift the beet and deliver it straight to the sugar factory.' : 'Bring the crop in to your storage.'}
    >
      {straw && (
        <label className="small check">
          <input type="checkbox" checked={bale} onChange={(e) => setBale(e.target.checked)} /> Bale the straw (about {t1(STRAW_PER_HA * effectiveHa(farm, f) * f.health)} t) for bedding or to sell.
          {!bale && <span className="muted"> Otherwise it is chopped and feeds the soil a little.</span>}
        </label>
      )}
    </Task>
  );
}

/** " · 150 L diesel", and what the tank lacks and costs on the spot. */
function fuelText(w: World, fuel: FuelPlan | undefined): string {
  if (!fuel || fuel.litres < 0.5) return '';
  const l = (x: number) => Math.ceil(x).toLocaleString('da-DK');
  if (fuel.bought < 0.5) return ` · ${l(fuel.litres)} L diesel`;
  return ` · ${l(fuel.litres)} L diesel, ${l(fuel.bought)} L of it bought on the spot at ${formatLitre(spotPrice(w))}`;
}

/**
 * One piece of field work and the ways to get it done: your own machines, a contractor, or, while
 * your machines are out, the queue. `after` is work that follows what is under way on the field,
 * which can only be queued.
 */
function Task({ g, f, kind, crop, opts, title, hint, after, children }: { g: GameView; f: FieldState; kind: JobKind; crop?: CropId; opts?: JobOpts; title?: string; hint?: ReactNode; after?: boolean; children?: ReactNode }) {
  const { w, farm } = g;
  const send = useStore((s) => s.send);
  // Each worked out once per render, and the quotes only when the job can go ahead.
  const blocked = after ? null : jobBlocker(w, farm, f, kind, crop, opts);
  const own = blocked || after ? null : quoteJob(w, farm, f, kind, false, crop, opts);
  const hire = blocked || after ? null : quoteJob(w, farm, f, kind, true, crop, opts);
  const missing = after ? missingCrew(farm, f, kind, opts) : null;
  const queued = farm.queue?.some((q) => q.fieldId === f.id && q.kind === kind);
  const hrs = (h: number) => (h < 1 ? 'under 1 h' : `about ${Math.ceil(h)} h`);
  // The game works out the route and the price itself; the command only says what to do.
  const order = (contractor: boolean) => send({ type: 'startJob', fieldId: f.id, kind, contractor, crop: crop ?? null, opts });
  const queue = () => send({ type: 'queueJob', fieldId: f.id, kind, crop: crop ?? null, opts });
  const queuedNote = <p className="small">⏳ Waiting in the queue for your own machines.</p>;
  return (
    <div className="task">
      <div className="task-title">{title ?? JOB_LABEL[kind]}</div>
      {hint && <p className="muted small task-hint">{hint}</p>}
      {children}
      {after ? (
        queued ? (
          queuedNote
        ) : missing ? (
          <p className="muted small">{missing} A contractor can be ordered once the work here is done.</p>
        ) : (
          <div className="choices">
            <Choice label="Queue for own machines" detail="Starts as soon as the work here is done. Paid when it starts." primary onClick={queue} />
          </div>
        )
      ) : blocked || !own || !hire ? (
        <p className="warn small">{blocked}</p>
      ) : (
        <div className="choices">
          {queued ? (
            queuedNote
          ) : own.busy ? (
            <Choice label="Queue for own machines" detail={`${own.reason} Starts when it is free.`} primary onClick={queue} />
          ) : own.available ? (
            <Choice label="Own machines" detail={hrs(own.hours) + fuelText(w, own.fuel)} price={formatMoney(own.cost)} primary cost={own.cost} onClick={() => order(false)} />
          ) : (
            // Not an option at all, so a line rather than a greyed-out button.
            <p className="muted small own-missing">Own machines: {lowerFirst(own.reason)}</p>
          )}
          <Choice
            label="Hire a contractor"
            detail={hrs(hire.hours) + (hire.waitHours ? ` · busy season, starts in ${waitText(hire.waitHours)}` : '')}
            price={formatMoney(hire.cost)}
            primary={!own.available && !own.busy}
            cost={hire.cost}
            onClick={() => order(true)}
          />
        </div>
      )}
    </div>
  );
}

/** "about 9 h", "about 2 days" */
function waitText(h: number): string {
  return h < 20 ? `about ${h} h` : `about ${Math.round(h / 24) || 1} day${Math.round(h / 24) > 1 ? 's' : ''}`;
}

function SowTask({ g, f, after }: { g: GameView; f: FieldState; after?: boolean }) {
  const { w, farm } = g;
  const doy = toDate(w.hour).dayOfYear;
  // Crops the farm can sow come first, in season before out of season; locked ones last.
  const rank = (c: (typeof CROPS)[CropId]) => (isUnlocked(farm, 'crop', c.id) ? 2 : 0) + (inWindow(doy, c.sowWindow) ? 1 : 0);
  const sorted = Object.values(CROPS).sort((a, b) => rank(b) - rank(a));
  // With animals on the field, grass is the useful choice: they can graze it.
  const grazed = grazersOn(farm, f.id).length > 0;
  const reminder = farm.reminders.find((r) => r.fieldId === f.id);
  const planned = farmPlan(farm).find((p) => p.fieldId === f.id);
  const [crop, setCrop] = useState<CropId>(reminder?.crop ?? planned?.crop ?? (grazed ? 'grass' : sorted[0].id));
  const c = CROPS[crop];
  const ok = inWindow(doy, c.sowWindow);
  const note = rotationNote(w, f, crop);
  const send = useStore((s) => s.send);
  const remind = (on: boolean) => send({ type: 'setSowReminder', fieldId: f.id, crop, on });
  return (
    <Task g={g} f={f} kind="sow" crop={crop} after={after} title={`Sow ${c.name.toLowerCase()}`}>
      <div className="crop-chips">
        {sorted.map((x) => {
          const n = rotationNote(w, f, x.id);
          // The card says what the crop is like, and what it would make of this field's rotation.
          const card = <CropCard id={x.id} ctx={g} extra={n && <p className={`small ${n.good ? 'good' : 'warn'}`}>🔄 Here: {n.text}</p>} />;
          return (
            <HoverCard key={x.id} card={card}>
              {isUnlocked(farm, 'crop', x.id) ? (
                <button className={`chip ${crop === x.id ? 'on' : ''} ${inWindow(doy, x.sowWindow) ? '' : 'off-season'}`} onClick={() => setCrop(x.id)}>
                  <TextureSwatch id={cropAsset(x.id)} size={12} />
                  {x.name}
                  {n && <span className={n.good ? 'good' : 'warn'}>{n.good ? ' ▲' : ' ▼'}</span>}
                </button>
              ) : (
                <button className="chip locked" onClick={openFarmBook}>
                  🔒 {x.name}
                </button>
              )}
            </HoverCard>
          );
        })}
      </div>
      <p className={`small ${ok ? 'muted' : 'warn'}`}>
        Sow {formatWindow(c.sowWindow)}
        {ok ? ' · in season now' : ' · out of season, so expect a much smaller harvest'} · <AboutLink entry={{ kind: 'crop', id: crop }} />
      </p>
      {note && <p className={`small ${note.good ? 'good' : 'warn'}`}>🔄 {note.text}</p>}
      {planned && (
        <p className="muted small">
          📅 The crop plan has {CROPS[planned.crop].name.toLowerCase()} here, sown {shortDay(absDay(planned.year, planned.day))}.
        </p>
      )}
      {c.cover && <p className="muted small">Not harvested: plough it in before your next crop to feed the soil.</p>}
      {!ok &&
        (reminder?.crop === crop ? (
          <p className="small reminder-set">
            🔔 You'll get a reminder when sowing opens.{' '}
            <button className="link-btn" onClick={() => remind(false)}>
              Cancel
            </button>
          </p>
        ) : (
          <button className="btn small" onClick={() => remind(true)}>
            🔔 Remind me when it's time to sow
          </button>
        ))}
    </Task>
  );
}

/** A shelterbelt round the field: plant one in the dormant season, watch it grow, or grub it out. */
function Shelterbelt({ g, f }: { g: GameView; f: FieldState }) {
  const { w, farm } = g;
  const send = useStore((s) => s.send);
  if (f.tenure !== 'owned' && f.hedge === null) return null;
  const node = unlockedBy('perk', 'hedges');
  const locked = node && !farm.progress.learned.includes(node);
  if (locked && f.hedge === null) return null; // nothing to show until the farm book has it
  const m = Math.round(f.perimeterM);
  if (f.hedge !== null) {
    const grown = f.hedge >= 1;
    return (
      <Section title="Shelterbelt" right={<span className="tag ok">{grown ? 'Grown' : 'Growing'}</span>}>
        <LevelBar value={f.hedge} label={grown ? `${m} m of hedge, full grown` : `${m} m of hedge, ${Math.round(f.hedge * 100)}% grown`} />
        <p className="muted small">
          Shelters the crop from wind and frost, flowers for the bees and harbours the insects that eat pests. It earns {formatMoney(m * HEDGE.paymentPerMetre)} a year with the area payment.
        </p>
        <ConfirmButton className="btn small ghost danger" confirm={`Sure? Grubbing it out costs ${formatMoney(hedgeRemovalCost(f))}`} onConfirm={() => send({ type: 'removeHedge', fieldId: f.id })}>
          Grub out…
        </ConfirmButton>
      </Section>
    );
  }
  const blocked = hedgeBlocker(w, farm, f);
  return (
    <Section title="Shelterbelt">
      <p className="muted small">A hedge round the field (læhegn) grows over {HEDGE.yearsToGrow} years, then lifts the crop, softens storms and frost, feeds the bees and keeps pests down. It takes a strip of the field.</p>
      {blocked && <p className="muted small">{blocked}</p>}
      <div className="choices">
        <Choice label="Plant a shelterbelt" detail={`${m} m round the field`} price={formatMoney(hedgeCost(f))} cost={hedgeCost(f)} disabled={!!blocked} onClick={() => send({ type: 'plantHedge', fieldId: f.id })} />
      </div>
    </Section>
  );
}

/** Water for the animals on a fenced field: natural water, or troughs (refilled by hand or by a well) and ponds here. */
function Water({ g, f }: { g: GameView; f: FieldState }) {
  const { farm } = g;
  const cap = waterCapacity(farm, f.id);
  const need = animalUnits(grazersOn(farm, f.id));
  const points = farm.buildings.filter((b) => b.fieldId === f.id && BUILDINGS[b.type].kind === 'water');
  const troughs = points.filter((b) => b.type === 'trough').length;
  const ponds = points.filter((b) => b.type === 'pond').length;
  const well = hasWell(farm, f.id);
  const level = troughLevel(farm, f.id);
  const days = waterDaysLeft(farm, f);
  const place = (type: 'trough' | 'well') => {
    const st = useStore.getState();
    st.setPlacing({ type, rotation: st.map?.fieldRotation(f.id) ?? 0 });
  };
  const what = [troughs && `${troughs} trough${troughs > 1 ? 's' : ''}`, ponds && `${ponds} pond${ponds > 1 ? 's' : ''}`].filter(Boolean).join(' and ');
  return (
    <>
      <div className="kv">
        <span>Water</span>
        <span className={cap < need - 1e-9 || !cap ? 'warn' : ''}>
          {f.naturalWater ? 'Natural pond' : cap ? `${what} · for ${Math.round(cap)} cows` : 'None yet'}
        </span>
      </div>
      {!f.naturalWater && (
        <>
          {level !== null && (
            <div className="kv">
              <span>Troughs</span>
              <LevelBar
                value={level}
                warnBelow={0.2}
                label={`${Math.round(level * 100)}% full`}
                text={well ? 'kept full by the well' : days < Infinity ? (days < 1 ? 'empty' : `${Math.floor(days)} days left`) : `${Math.round(level * 100)}%`}
              />
            </div>
          )}
          {!cap && <p className={need > 0 ? 'warn small' : 'muted small'}>{need > 0 ? 'The animals here have no water: put up a trough.' : 'Animals need water on the field before they can go out here.'}</p>}
          {cap > 0 && cap < need - 1e-9 && <p className="warn small">Not enough water for the animals here.</p>}
          {level !== null && !well && (level < 0.5 || days <= 7) && !f.jobId && <Task g={g} f={f} kind="water" title="Refill the troughs" hint="Take the water tank out and fill them up. A full trough lasts about three weeks." />}
          <div className="choices">
            <Choice label="Put up a trough" detail={`Water for ${BUILDINGS.trough.water} cows`} price={formatMoney(BUILDINGS.trough.price)} cost={BUILDINGS.trough.price} onClick={() => place('trough')} />
            {!well && isUnlocked(farm, 'building', 'well') && (
              <Choice label="Drill a well" detail="Keeps the troughs here full" price={formatMoney(BUILDINGS.well.price)} cost={BUILDINGS.well.price} onClick={() => place('well')} />
            )}
          </div>
        </>
      )}
    </>
  );
}

/** "3.2 t: 2.0 t from your stores, 1.2 t bought for 2.500 kr" */
function feedHint(plan: FeedPlan): string {
  const sum = (x: FeedPlan['stored']) => Object.values(x).reduce((a, t) => a + (t ?? 0), 0);
  const stored = sum(plan.stored);
  const bought = sum(plan.bought);
  const from = [stored > 0.005 && `${t1(stored)} t from your stores`, bought > 0.005 && `${t1(bought)} t bought for ${formatMoney(plan.cost)}`].filter(Boolean).join(', ');
  return `${t1(plan.tonnes)} t, enough for ${FEED.deliverDays} days: ${from}.`;
}

/** Feed carted out to the animals on a field: what is stacked there, how long it lasts, and bringing more. */
function Feed({ g, f }: { g: GameView; f: FieldState }) {
  const { w, farm } = g;
  const full = fieldRation(farm, f, true);
  if (full.hay + full.grain <= 0) return null;
  const now = fieldRation(farm, f);
  const eating = now.hay + now.grain > 0;
  const days = feedDaysLeft(farm, f);
  const hay = feedStock(f, 'hay');
  const grain = feedStock(f, 'grain');
  const stacked = [hay > 0.005 && `${t1(hay)} t hay and silage`, grain > 0.005 && `${t1(grain)} t grain`].filter(Boolean).join(' · ') || 'None';
  const plan = feedDelivery(w, farm, f);
  return (
    <>
      <div className="kv">
        <span>Feed</span>
        <span className={eating && days <= FEED.warnDays ? 'warn' : ''}>{stacked}</span>
      </div>
      <p className={`small ${eating && days <= FEED.warnDays ? 'warn' : 'muted'}`}>
        {!eating ? 'They graze the grass for now. Bring hay out before it runs short.' : days < 1e-6 ? 'The animals here have run out of feed.' : `Enough for about ${Math.floor(days)} days.`}
      </p>
      {farm.feedDeal && <p className="muted small">🚛 The feed merchant keeps this field topped up.</p>}
      {!f.jobId && plan.tonnes > 0.01 && <Task g={g} f={f} kind="feed" title="Bring feed" hint={feedHint(plan)} />}
    </>
  );
}

/**
 * Fence, water and animals belong together: the fence is what lets animals graze. On a pasture
 * this leads the pane; on a crop field it waits, folded, at the bottom.
 */
function Grazing({ g, f }: { g: GameView; f: FieldState }) {
  const { farm } = g;
  const send = useStore((s) => s.send);
  const herds = herdsAt(farm, 'field', f.id);
  const pasture = grazersOn(farm, f.id).length > 0;
  const cropped = f.status === 'growing' || f.status === 'ripe';
  const body = (
    <>
      {!f.fenced && (
        <>
          <p className="muted small">Put up a fence so animals can graze here.</p>
          <div className="choices">
            <Choice
              label="Build fence"
              detail={`${Math.round(f.perimeterM)} m around the field`}
              price={formatMoney(fenceCost(f.perimeterM))}
              cost={fenceCost(f.perimeterM)}
              onClick={() => send({ type: 'buildFence', fieldId: f.id })}
            />
          </div>
        </>
      )}
      {herds.map((h) => (
        <div key={h.id} className="kv">
          <span>{herdLabel(h.species, h.count)}</span>
          <LevelBar value={h.health} warnBelow={HERD_HEALTH_OK} label="Health" text={`${Math.round(h.health * 100)}% health`} />
        </div>
      ))}
      {f.fenced && <Water g={g} f={f} />}
      {f.fenced && <Feed g={g} f={f} />}
      {(f.fenced || herds.length > 0) && (
        <button className="btn small" onClick={() => useStore.getState().setPanel('animals')}>
          {herds.length ? 'Manage animals…' : 'Buy or move animals…'}
        </button>
      )}
    </>
  );
  if (pasture) {
    return (
      <Section title="Animals" right={<span className="tag ok">Fenced</span>}>
        {body}
      </Section>
    );
  }
  // A crop field: animals can only come once the crop is off, so this is for later.
  return (
    <Section title="Grazing" right={f.fenced ? <span className="tag ok">Fenced</span> : null}>
      {cropped && <p className="muted small">Animals can graze here once the crop is harvested.</p>}
      <details className="more" open={!cropped && f.fenced}>
        <summary>{f.fenced ? 'Water and animals…' : 'Fence it for animals…'}</summary>
        {body}
      </details>
    </Section>
  );
}
