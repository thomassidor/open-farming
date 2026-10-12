import { useState, type ReactNode } from 'react';
import { COMMODITIES, CROPS, ECONOMY, GRASS, HOEING, LIME, N_MAX, PRESSURE, SPRAYS, SPREADS, STRAW_PER_HA, type CropId, type JobKind, type SprayProduct, type SpreadSource } from '../sim/data';
import { buildFence, buyField, fieldPrice, leaseField, releaseField, setSowReminder } from '../sim/commands';
import { annualLease, fenceCost, formatMoney, landPrice } from '../sim/economy';
import { diseaseName, exposed, needsCare, pestName, pressureLabel, sprayBlocker } from '../sim/protection';
import { effectiveHa, expectedYield, leavesStraw, stageLabel } from '../sim/crops';
import { JOB_LABEL, jobBlocker, manureNeeded, quoteJob, startJob, type JobOpts } from '../sim/jobs';
import { dispatchFor } from '../geo/dispatch';
import { formatWindow, inWindow, toDate } from '../sim/calendar';
import { fieldLabel } from '../sim/query';
import { grazersOn, herdsAt, stocking } from '../sim/animals';
import { progressOf, rotationNote, sprayChoice, spreadChoice, spreadUsable } from '../sim/advice';
import { fertilityLabel, herdLabel, limeLabel } from '../sim/labels';
import { rivalOwner, type FieldInfo, type FieldState, type GameState, type Rival } from '../sim/state';
import { TEMPER_LABEL } from '../sim/rivals';
import { RIVAL_COLOURS, cropAsset, patternId } from '../assets';
import { useGame, useStore } from './store';
import { SeasonStrip } from './fieldUi';
import { Bar, Section, SoilBar, TextureSwatch, openFarmBook, t1 } from './ui';
import { TREE, isUnlocked, unlockedBy } from '../sim/progress';

// Top to bottom the pane follows the order a player thinks in: what is this land,
// where is it in the season, what can I do next, who grazes it, and finally letting it go.

export function FieldPanel() {
  const g = useGame();
  const region = useStore((s) => s.region)!;
  const id = useStore((s) => s.selectedFieldId);
  if (!id) return null;
  const info = region.info.get(id);
  if (!info) return null;
  const f = g.fields[id];
  const rival = f ? undefined : rivalOwner(g, id);
  const close = () => {
    useStore.getState().map?.setSelected(null);
    useStore.setState({ selectedFieldId: null });
  };

  return (
    <aside className="side card field-panel">
      {/* Sticky, so the field's state stays in view while scrolling through the options. */}
      <header className="field-head">
        <button className="close" onClick={close} aria-label="Close">
          ×
        </button>
        <h2>
          {f ? (id === g.homeFieldId ? 'Home field' : f.tenure === 'owned' ? 'Your field' : 'Leased field') : rival ? `${rival.name}’s field` : 'Field for sale'}
          <span className="muted"> · {fieldLabel(id)}</span>
        </h2>
        {f && <FieldProgress g={g} f={f} />}
      </header>
      <LandFacts g={g} info={info} f={f} />
      {f ? <OwnedField g={g} f={f} /> : rival ? <RivalField g={g} r={rival} f={rival.fields[id]} /> : <ForSale g={g} info={info} />}
    </aside>
  );
}

/** The land itself: size, soil and what really grows here. Doesn't change during play. */
function LandFacts({ g, info, f }: { g: GameState; info: FieldInfo; f?: FieldState }) {
  const built = f ? f.ha - effectiveHa(g, f) : 0;
  return (
    <dl className="facts small land">
      <dt>Size</dt>
      <dd>
        {info.ha.toFixed(1)} ha{built > 0.005 && <span className="muted"> · {built.toFixed(2)} ha under buildings</span>}
      </dd>
      <dt>Soil</dt>
      <dd>
        <SoilBar soil={info.soil} />
      </dd>
      <dt>Real crop 2026</dt>
      <dd>{info.realCrop || '—'}</dd>
    </dl>
  );
}

/** A neighbour's field: what they grow, and that it isn't for sale. */
function RivalField({ g, r, f }: { g: GameState; r: Rival; f: FieldState }) {
  const work = r.work[f.id];
  return (
    <Section title="Neighbour’s land">
      <p>
        <span className="rival-dot" style={{ background: RIVAL_COLOURS[r.colour] }} /> {r.name}, a {TEMPER_LABEL[r.temper]} farmer,{' '}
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
            <dd>≈ {t1(expectedYield(g, f))} t</dd>
          </>
        )}
      </dl>
      <p className="muted small">Not for sale. If {r.name} ever lets it go, you’ll hear about it.</p>
    </Section>
  );
}

function ForSale({ g, info }: { g: GameState; info: FieldInfo }) {
  const act = useStore((s) => s.act);
  const price = fieldPrice(g, info);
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
          disabled={g.money < price}
          onClick={() => act((s) => buyField(s, info))}
        />
        <Choice label="Lease" detail="Paid yearly, hand back any time" price={`${formatMoney(annualLease(full))} / year`} onClick={() => act((s) => leaseField(s, info))} />
      </div>
      {g.money < price && <p className="muted small">You can borrow money from the bank in Finance.</p>}
    </Section>
  );
}

function OwnedField({ g, f }: { g: GameState; f: FieldState }) {
  const act = useStore((s) => s.act);
  return (
    <>
      <CropStatus g={g} f={f} />
      <CropCare g={g} f={f} />
      {/* While work runs, the progress header says who is doing what. */}
      {!f.jobId && <Work g={g} f={f} />}
      <Soil g={g} f={f} />
      <Grazing g={g} f={f} />
      {f.id !== g.homeFieldId && (
        <footer className="panel-foot">
          <button
            className="btn ghost small danger"
            onClick={() => act((s) => releaseField(s, f.id))}
            title={f.tenure === 'owned' ? `Sell for ${Math.round(ECONOMY.sellFieldFactor * 100)}% of its value` : 'Hand the field back'}
          >
            {f.tenure === 'owned' ? `Sell field · ${formatMoney(f.value * ECONOMY.sellFieldFactor)}` : 'End lease'}
          </button>
        </footer>
      )}
    </>
  );
}

/** Always-visible state of the field: which step it is at, and how far along. */
function FieldProgress({ g, f }: { g: GameState; f: FieldState }) {
  const { steps, text, wait } = progressOf(g, f);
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

/** What is on the field right now. Bare ground has nothing more to say than the header. */
function CropStatus({ g, f }: { g: GameState; f: FieldState }) {
  const crop = f.crop ? CROPS[f.crop] : null;
  if (f.status === 'growing' || f.status === 'ripe') {
    return (
      <Section title={crop?.name ?? 'Crop'}>
        <div className="kv">
          <span>Health</span>
          <Bar value={f.health} color={f.health > 0.75 ? 'var(--green)' : 'var(--warn)'} />
        </div>
        <p className="muted small">Expected harvest ≈ {t1(expectedYield(g, f))} t</p>
        {f.damage > 0.005 && <p className="muted small">About {Math.round(f.damage * 100)}% of it lost to weeds, pests and disease so far.</p>}
      </Section>
    );
  }
  // Short grass: the field work section already says it is growing back.
  if (f.status === 'grass' && f.growth >= GRASS.mowFrom && !grazersOn(g, f.id).length) {
    return (
      <Section title={crop?.name ?? 'Grass'}>
        <p className="muted small">Mowing now gives ≈ {t1(expectedYield(g, f))} t of hay.</p>
      </Section>
    );
  }
  return null;
}

/** The next field work, in the order it should be done. */
function Work({ g, f }: { g: GameState; f: FieldState }) {
  switch (f.status) {
    case 'ripe':
      return (
        <Section title="Next step">
          <HarvestTask g={g} f={f} />
        </Section>
      );
    case 'grass':
      if (grazersOn(g, f.id).length) {
        return (
          <Section title="Field work">
            <p className="muted small">Nothing to do: the animals are grazing here and keep the grass short.</p>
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
            <Task g={g} f={f} kind="mow" hint="Cut the grass for hay. It grows back." />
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
      if (grazersOn(g, f.id).length) {
        // Ploughing is blocked with animals on the field; grass is the one thing worth sowing.
        return (
          <Section title="Next step">
            <p className="muted small">The animals have nothing to graze here, so they eat stored feed. Sow grass for them.</p>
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

/** Weeds, pests and disease on a growing crop, and what can be done about them. */
function CropCare({ g, f }: { g: GameState; f: FieldState }) {
  if (!exposed(f)) return null;
  const crop = f.crop!;
  const rows: { label: string; value: number }[] = [
    { label: 'Weeds', value: f.weeds },
    { label: capital(pestName(crop)), value: f.pests },
    { label: capital(diseaseName(crop)), value: f.disease },
  ];
  return (
    <Section title="Crop care">
      {rows.map((r) => (
        <div className="kv" key={r.label}>
          <span>{r.label}</span>
          <span className="soil">
            <Bar value={r.value} color={r.value >= PRESSURE.careAt ? 'var(--warn)' : 'var(--green)'} /> <span className="muted">{pressureLabel(r.value)}</span>
          </span>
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
    </Section>
  );
}

const capital = (x: string) => x[0].toUpperCase() + x.slice(1);

const SPRAY_HINT: Record<SprayProduct, string> = {
  herbicide: 'Clears most of the weeds while the crop is still small.',
  insecticide: 'Clears the insect pests.',
  fungicide: 'Stops the disease. It can come back in damp weather.',
  biocontrol: 'Releases ladybirds and other helpers that eat most of the pests. Fine for organic farms.',
};

/** Spray the crop: the product that deals with its worst trouble is picked first. */
function SprayTask({ g, f }: { g: GameState; f: FieldState }) {
  const [picked, setPicked] = useState<SprayProduct | null>(null);
  const products = Object.keys(SPRAYS) as SprayProduct[];
  const product = sprayChoice(g, f, picked);
  return (
    <Task g={g} f={f} kind="spray" opts={{ product }} title={product === 'biocontrol' ? 'Release ladybirds' : `Spray ${SPRAYS[product].name.toLowerCase()}`} hint={SPRAY_HINT[product]}>
      <div className="crop-chips">
        {products.map((p) => (
          <button key={p} className={`chip ${p === product ? 'on' : ''}`} disabled={!!sprayBlocker(g, f, p)} title={sprayBlocker(g, f, p) ?? ''} onClick={() => setPicked(p)}>
            {SPRAYS[p].name}
          </button>
        ))}
      </div>
    </Task>
  );
}

/** Soil fertility, what grew here before, and fertilising. */
function Soil({ g, f }: { g: GameState; f: FieldState }) {
  const low = f.nitrogen < 0.7;
  const blocked = f.jobId ? null : jobBlocker(g, f, 'spread');
  return (
    <Section title="Soil">
      <div className="kv">
        <span>Fertility</span>
        <span className="soil">
          <Bar value={f.nitrogen / N_MAX} color={low ? 'var(--warn)' : 'var(--green)'} /> <span className="muted">{fertilityLabel(f.nitrogen)}</span>
        </span>
      </div>
      <div className="kv">
        <span>Lime</span>
        <span className="soil">
          <Bar value={f.lime} color={f.lime < LIME.good ? 'var(--warn)' : 'var(--green)'} /> <span className="muted">{limeLabel(f.lime)}</span>
        </span>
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
function SpreadTask({ g, f }: { g: GameState; f: FieldState }) {
  const need = manureNeeded(g, f);
  const usable = (s: SpreadSource) => spreadUsable(g, f, s);
  const [picked, setPicked] = useState<SpreadSource | null>(null);
  const source = spreadChoice(g, f, picked);
  const pct = (n: number) => `${Math.round((n / N_MAX) * 100)}%`;
  const hint: Record<SpreadSource, string> = {
    fertiliser: `Mineral fertiliser lifts fertility by about ${pct(SPREADS.fertiliser.n)}, and sours the soil a little. Clover, catch crops, manure and a good rotation feed the soil for free.`,
    pellets: `Pelleted poultry manure lifts fertility by about ${pct(SPREADS.pellets.n)}. Allowed on organic farms.`,
    manure: `Uses ${Math.ceil(need)} t of your ${Math.floor(g.manure)} t of manure and lifts fertility by about ${pct(SPREADS.manure.n)}.`,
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
            {c === 'manure' ? `Manure · ${Math.floor(g.manure)} t` : SPREADS[c].name}
          </button>
        ))}
      </div>
    </Task>
  );
}

/** Harvest, with the option to bale the straw behind the combine. */
function HarvestTask({ g, f }: { g: GameState; f: FieldState }) {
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
          <input type="checkbox" checked={bale} onChange={(e) => setBale(e.target.checked)} /> Bale the straw (about {t1(STRAW_PER_HA * effectiveHa(g, f) * f.health)} t) for bedding or to sell.
          {!bale && <span className="muted"> Otherwise it is chopped and feeds the soil a little.</span>}
        </label>
      )}
    </Task>
  );
}

function Task({ g, f, kind, crop, opts, title, hint, children }: { g: GameState; f: FieldState; kind: JobKind; crop?: CropId; opts?: JobOpts; title?: string; hint?: ReactNode; children?: ReactNode }) {
  const act = useStore((s) => s.act);
  const region = useStore((s) => s.region)!;
  // Each worked out once per render, and the quotes only when the job can go ahead.
  const blocked = jobBlocker(g, f, kind, crop, opts);
  const own = blocked ? null : quoteJob(g, f, kind, false, crop, opts);
  const hire = blocked ? null : quoteJob(g, f, kind, true, crop, opts);
  const hrs = (h: number) => (h < 1 ? 'under 1 h' : `about ${Math.ceil(h)} h`);
  // Where the machines set off from; worked out here because the sim knows nothing of roads.
  const order = (contractor: boolean) => act((s) => startJob(s, f.id, kind, contractor, crop ?? null, dispatchFor(region).plan(s, f.id, contractor), opts));
  return (
    <div className="task">
      <div className="task-title">{title ?? JOB_LABEL[kind]}</div>
      {hint && <p className="muted small task-hint">{hint}</p>}
      {children}
      {blocked || !own || !hire ? (
        <p className="warn small">{blocked}</p>
      ) : (
        <div className="choices">
          <Choice
            label="Own machines"
            detail={own.available ? hrs(own.hours) : own.reason}
            price={own.available ? formatMoney(own.cost) : undefined}
            primary={own.available}
            disabled={!own.available || g.money < own.cost}
            onClick={() => order(false)}
          />
          <Choice
            label="Hire a contractor"
            detail={hrs(hire.hours) + (hire.waitHours ? ` · busy season, starts in ${waitText(hire.waitHours)}` : '')}
            price={formatMoney(hire.cost)}
            primary={!own.available}
            disabled={g.money < hire.cost}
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

/** One way of getting something done: what, how long or why not, and the price. */
function Choice({ label, detail, price, primary, disabled, onClick }: { label: string; detail?: string; price?: string; primary?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button className={`btn choice ${primary ? 'recommended' : ''}`} disabled={disabled} onClick={onClick}>
      <span className="choice-main">
        <b>{label}</b>
        {detail && <small>{detail}</small>}
      </span>
      {price && <span className="choice-price">{price}</span>}
    </button>
  );
}

function SowTask({ g, f }: { g: GameState; f: FieldState }) {
  const doy = toDate(g.hour).dayOfYear;
  // Crops the farm can sow come first, in season before out of season; locked ones last.
  const rank = (c: (typeof CROPS)[CropId]) => (isUnlocked(g, 'crop', c.id) ? 2 : 0) + (inWindow(doy, c.sowWindow) ? 1 : 0);
  const sorted = Object.values(CROPS).sort((a, b) => rank(b) - rank(a));
  // With animals on the field, grass is the useful choice: they can graze it.
  const grazed = grazersOn(g, f.id).length > 0;
  const reminder = g.reminders.find((r) => r.fieldId === f.id);
  const [crop, setCrop] = useState<CropId>(reminder?.crop ?? (grazed ? 'grass' : sorted[0].id));
  const c = CROPS[crop];
  const ok = inWindow(doy, c.sowWindow);
  const note = rotationNote(g, f, crop);
  const act = useStore((s) => s.act);
  const remind = (on: boolean) => act((s) => setSowReminder(s, f.id, crop, on));
  return (
    <Task g={g} f={f} kind="sow" crop={crop} title={`Sow ${c.name.toLowerCase()}`}>
      <div className="crop-chips">
        {sorted.map((x) =>
          isUnlocked(g, 'crop', x.id) ? (
            <button
              key={x.id}
              className={`chip ${crop === x.id ? 'on' : ''} ${inWindow(doy, x.sowWindow) ? '' : 'off-season'}`}
              onClick={() => setCrop(x.id)}
              title={`Sow ${formatWindow(x.sowWindow)}`}
            >
              <TextureSwatch id={cropAsset(x.id)} size={12} />
              {x.name}
              {(() => {
                const n = rotationNote(g, f, x.id);
                return n ? <span className={n.good ? 'good' : 'warn'}>{n.good ? ' ▲' : ' ▼'}</span> : null;
              })()}
            </button>
          ) : (
            <button key={x.id} className="chip locked" onClick={openFarmBook} title={`Learn ${TREE[unlockedBy('crop', x.id)!].name} in the farm book`}>
              🔒 {x.name}
            </button>
          ),
        )}
      </div>
      <p className={`small ${ok ? 'muted' : 'warn'}`}>
        Sow {formatWindow(c.sowWindow)}
        {ok ? ' · in season now' : ' · out of season, so expect a much smaller harvest'}
      </p>
      {note && <p className={`small ${note.good ? 'good' : 'warn'}`}>🔄 {note.text}</p>}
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

/** Fence and animals belong together: the fence is what lets animals graze. */
function Grazing({ g, f }: { g: GameState; f: FieldState }) {
  const act = useStore((s) => s.act);
  const herds = herdsAt(g, 'field', f.id);
  // Beehives don't graze: the pasture notes are about the animals that do.
  const grazers = grazersOn(g, f.id);
  const use = stocking(g, f.id);
  return (
    <Section title="Grazing" right={f.fenced ? <span className="tag ok">Fenced</span> : null}>
      {!f.fenced && (
        <>
          <p className="muted small">Put up a fence so animals can graze here.</p>
          <div className="choices">
            <Choice
              label="Build fence"
              detail={`${Math.round(f.perimeterM)} m around the field`}
              price={formatMoney(fenceCost(f.perimeterM))}
              disabled={g.money < fenceCost(f.perimeterM)}
              onClick={() => act((s) => buildFence(s, f.id))}
            />
          </div>
        </>
      )}
      {f.fenced && herds.length === 0 && <p className="muted small">No animals here yet.</p>}
      {herds.map((h) => (
        <div key={h.id} className="kv">
          <span>{herdLabel(h.species, h.count)}</span>
          <Bar value={h.health} color={h.health > 0.7 ? 'var(--green)' : 'var(--warn)'} label="Health" />
        </div>
      ))}
      {grazers.length > 0 && (
        <p className={`small ${f.status !== 'grass' || use > 1 ? 'warn' : 'muted'}`}>
          Pasture use {Math.round(use * 100)}%
          {f.status !== 'grass' ? ' · no grass here, so the animals eat stored feed' : use > 1 ? ' · overgrazed, so expect to feed hay' : ''}
        </p>
      )}
      {(f.fenced || herds.length > 0) && (
        <button className="btn small" onClick={() => useStore.getState().setPanel('animals')}>
          {herds.length ? 'Manage animals…' : 'Buy or move animals…'}
        </button>
      )}
    </Section>
  );
}
