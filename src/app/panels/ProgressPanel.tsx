import { useState } from 'react';
import { BUILDINGS, MACHINES, SPECIES, type BuildingType, type MachineType, type Species } from '../../sim/data';
import { formatMoney } from '../../sim/economy';
import {
  BASICS,
  BRANCHES,
  LEVELS,
  MILESTONES,
  TREE,
  NODE_IDS,
  isLearned,
  learnBlocker,
  levelProgress,
  unlocksOf,
  type Branch,
  type NodeDef,
  type NodeId,
} from '../../sim/progress';
import { useGame, useStore, type GameView } from '../store';
import { Bar, NodeArtView, UnlockArt } from '../ui';

/** Tree layout, in px: one column per depth, one row per lane slot. */
const COL = 206;
const ROW = 88;
const NODE_W = 174;
const NODE_H = 72;
const ROWS = 12;
const COLS = 4;
/** Rows each branch's lane spans. */
const LANES: { branch: Branch; from: number; to: number }[] = [
  { branch: 'fields', from: 0, to: 3 },
  { branch: 'machinery', from: 4, to: 5 },
  { branch: 'livestock', from: 6, to: 10 },
  { branch: 'business', from: 11, to: 11 },
];

const MILESTONE_ICON: Record<string, string> = {
  plough: '🚜',
  sow: '🌱',
  harvest: '🌾',
  sold: '🪙',
  animals: '🐑',
  contract: '✍️',
  profit: '📈',
  harvest100: '🧺',
  harvest500: '🌾',
  harvest2000: '🍞',
  land20: '🗺️',
  land50: '🏡',
  land100: '🌄',
  harvest5000: '🏛️',
  harvest10000: '🚂',
  land200: '🌅',
  land300: '👑',
  herd50: '🐄',
  herd200: '🐖',
  herd500: '🐓',
  goals: '🎯',
  profit3: '📊',
  profit5: '🏦',
  profit8: '🌳',
  worth3: '💰',
  worth5: '🏆',
  worth10: '💎',
  worth20: '🥇',
};

type NodeState = 'learned' | 'ready' | 'short' | 'locked';

function nodeState(g: GameView, id: NodeId): NodeState {
  const { farm } = g;
  if (isLearned(farm, id)) return 'learned';
  if (TREE[id].requires.some((r) => !isLearned(farm, r))) return 'locked';
  return farm.progress.points >= TREE[id].cost ? 'ready' : 'short';
}

const centre = (x: number, y: number) => ({
  cx: x * COL + NODE_W / 2 + 8,
  cy: y * ROW + NODE_H / 2 + 10,
});

export function ProgressPanel() {
  const g = useGame();
  const { farm } = g;
  const [tab, setTab] = useState<'tree' | 'milestones'>('tree');
  const [picked, setPicked] = useState<NodeId | 'basics'>(() => NODE_IDS.find((id) => nodeState(g, id) === 'ready') ?? 'basics');
  return (
    <>
      <LevelHeader g={g} />
      <div className="tabs">
        <button className={`tab ${tab === 'tree' ? 'on' : ''}`} onClick={() => setTab('tree')}>
          Farm book
        </button>
        <button className={`tab ${tab === 'milestones' ? 'on' : ''}`} onClick={() => setTab('milestones')}>
          Milestones {Object.keys(farm.progress.milestones).length}/{MILESTONES.length}
        </button>
      </div>
      {tab === 'tree' ? (
        <div className="book">
          <Tree g={g} picked={picked} onPick={setPicked} />
          <NodeDetail g={g} id={picked} />
        </div>
      ) : (
        <Milestones g={g} />
      )}
    </>
  );
}

function LevelHeader({ g }: { g: GameView }) {
  const { farm } = g;
  const p = farm.progress;
  const top = p.level >= LEVELS.length;
  return (
    <div className="level-head">
      <div className="level-badge" title={`Farm level ${p.level}`}>
        {p.level}
      </div>
      <div className="level-info">
        <strong>{LEVELS[p.level - 1].title}</strong>
        <Bar value={levelProgress(farm)} color="var(--gold)" />
        <span className="muted small">
          {top ? 'The top level. Well farmed!' : `${p.earned} / ${LEVELS[p.level].at} know-how earned towards ${LEVELS[p.level].title.toLowerCase()}`}
        </span>
      </div>
      <div className={`knowhow ${p.points > 0 ? 'has' : ''}`} title="Know-how to spend in the farm book">
        <span className="coin">{p.points}</span>
        <span className="small">know-how</span>
      </div>
    </div>
  );
}

function Tree({ g, picked, onPick }: { g: GameView; picked: NodeId | 'basics'; onPick: (id: NodeId | 'basics') => void }) {
  const { farm } = g;
  const w = COLS * COL;
  const h = ROWS * ROW + 8;
  const links: { from: { x: number; y: number }; to: NodeDef; on: boolean }[] = [];
  for (const n of Object.values(TREE)) {
    if (!n.requires.length) links.push({ from: BASICS, to: n, on: isLearned(farm, n.id) });
    for (const r of n.requires) links.push({ from: TREE[r], to: n, on: isLearned(farm, n.id) });
  }
  return (
    <div className="tree-scroll">
      <div className="tree" style={{ width: w, height: h }}>
        {LANES.map((l) => (
          <div
            key={l.branch}
            className="lane"
            style={{
              top: l.from * ROW + 4,
              height: (l.to - l.from + 1) * ROW,
              ['--lane' as string]: BRANCHES[l.branch].color,
            }}
          >
            <span className="lane-name">{BRANCHES[l.branch].name}</span>
          </div>
        ))}
        <svg className="tree-links" width={w} height={h} aria-hidden="true">
          {links.map(({ from, to, on }, i) => {
            const a = centre(from.x, from.y);
            const b = centre(to.x, to.y);
            const x1 = a.cx + NODE_W / 2 - 6;
            const x2 = b.cx - NODE_W / 2 + 6;
            const mid = (x1 + x2) / 2;
            const ready = !on && to.requires.every((r) => isLearned(farm, r));
            return (
              <path
                key={i}
                d={`M${x1} ${a.cy} C${mid} ${a.cy}, ${mid} ${b.cy}, ${x2} ${b.cy}`}
                className={on ? 'on' : ready ? 'ready' : ''}
                style={{
                  stroke: on || ready ? BRANCHES[to.branch].color : undefined,
                }}
              />
            );
          })}
        </svg>
        <button
          className={`node learned basics ${picked === 'basics' ? 'picked' : ''}`}
          style={{
            left: BASICS.x * COL + 8,
            top: BASICS.y * ROW + 10,
            width: NODE_W,
            height: NODE_H,
          }}
          onClick={() => onPick('basics')}
        >
          <NodeArtView art={BASICS.art} size={48} />
          <span className="node-text">
            <b>{BASICS.name}</b>
            <span className="muted small">Where every farm starts</span>
          </span>
        </button>
        {Object.values(TREE).map((n) => {
          const st = nodeState(g, n.id);
          return (
            <button
              key={n.id}
              className={`node ${st} ${picked === n.id ? 'picked' : ''}`}
              style={{
                left: n.x * COL + 8,
                top: n.y * ROW + 10,
                width: NODE_W,
                height: NODE_H,
                ['--lane' as string]: BRANCHES[n.branch].color,
              }}
              onClick={() => onPick(n.id)}
              title={n.text}
            >
              <span className="node-art">
                <NodeArtView art={n.art} size={48} />
                {st === 'learned' && <span className="node-check">✓</span>}
                {st === 'locked' && <span className="node-lock">🔒</span>}
              </span>
              <span className="node-text">
                <b>{n.name}</b>
                {st === 'learned' ? <span className="muted small">Learned</span> : <Cost n={n.cost} short={st === 'short' || st === 'locked'} />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Most coins drawn in a row; dearer nodes show one coin and the number, so they fit the node. */
const MAX_COINS = 5;

/** The cost as a row of little coins. */
function Cost({ n, short }: { n: number; short?: boolean }) {
  return (
    <span className={`cost ${short ? 'short' : ''}`}>
      {Array.from({ length: n > MAX_COINS ? 1 : n }, (_, i) => (
        <i key={i} className="mini-coin" />
      ))}
      <span className="small">{n}</span>
    </span>
  );
}

/** What it costs to buy one, for the detail strip. */
function unlockPrice(kind: string, id: string): string | null {
  if (kind === 'machine') return formatMoney(MACHINES[id as MachineType].price);
  if (kind === 'building') return BUILDINGS[id as BuildingType].price ? formatMoney(BUILDINGS[id as BuildingType].price) : 'Free';
  if (kind === 'species') return `${formatMoney(SPECIES[id as Species].buyPrice)} each`;
  return null;
}

function NodeDetail({ g, id }: { g: GameView; id: NodeId | 'basics' }) {
  const { farm } = g;
  const send = useStore((s) => s.send);
  const n = id === 'basics' ? null : TREE[id];
  const def = n ?? BASICS;
  const blocker = n ? learnBlocker(farm, n.id) : null;
  const learned = !n || isLearned(farm, n.id);
  return (
    <div
      className="node-detail"
      style={{
        ['--lane' as string]: n ? BRANCHES[n.branch].color : 'var(--accent)',
      }}
    >
      <NodeArtView art={def.art} size={64} />
      <div className="node-detail-body">
        <div className="node-detail-head">
          <strong>{def.name}</strong>
          {n && <span className="tag">{BRANCHES[n.branch].name}</span>}
          {learned && <span className="tag ok">{n ? 'Learned' : 'Always yours'}</span>}
        </div>
        <p className="small">{def.text}</p>
        <ul className="unlock-list">
          {unlocksOf(def).map((u) => (
            <li key={u.kind + u.id}>
              <UnlockArt kind={u.kind} id={u.id} size={34} />
              <span>
                {u.name}
                {unlockPrice(u.kind, u.id) && <span className="muted small"> · {unlockPrice(u.kind, u.id)}</span>}
              </span>
            </li>
          ))}
        </ul>
      </div>
      {n && !learned && (
        <div className="learn-col">
          <button className={`btn primary learn-btn ${blocker ? '' : 'ready'}`} disabled={!!blocker} onClick={() => send({ type: 'learnNode', node: n.id })}>
            Learn
            <Cost n={n.cost} />
          </button>
          {blocker && <span className="warn small">{blocker}</span>}
        </div>
      )}
    </div>
  );
}

function Milestones({ g }: { g: GameView }) {
  const { farm } = g;
  return (
    <>
      <p className="muted small">Each milestone earns know-how once. Every goal you meet in a year earns one more.</p>
      <div className="medals">
        {MILESTONES.map((m) => {
          const done = !!farm.progress.milestones[m.id];
          const [now, target] = m.measure?.(g.w, farm) ?? [0, 0];
          return (
            <div key={m.id} className={`medal-tile ${done ? 'done' : ''}`}>
              <span className={`medal ${m.points >= 5 ? 'gold' : m.points > 1 ? 'silver' : 'bronze'}`}>{MILESTONE_ICON[m.id] ?? '⭐'}</span>
              <span className="medal-text">
                <b>{m.name}</b>
                <span className="muted small">{m.text}</span>
                {!done && m.measure && (
                  <>
                    <Bar value={now / target} color="var(--gold)" />
                    <span className="muted small">
                      {target >= 1e6 ? `${formatMoney(now)} of ${formatMoney(target)}` : `${Math.floor(Math.min(now, target)).toLocaleString('da-DK')} / ${target.toLocaleString('da-DK')}`}
                    </span>
                  </>
                )}
              </span>
              <span className="medal-points">+{m.points}</span>
            </div>
          );
        })}
      </div>
    </>
  );
}
