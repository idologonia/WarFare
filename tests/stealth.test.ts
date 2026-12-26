import { describe, expect, it } from 'vitest';
import { freshMission, place, isolate } from './helpers';
import { canSee, isAmbush, stealthOf } from '@/game/visibility/visibility';
import { estimateHit } from '@/game/combat/hit';

function duel() {
  const m = freshMission(31);
  m.dispatch({ type: 'startBattle' });
  const s = m.state;
  const a = s.units.find((u) => u.side === 'blue' && u.classId === 'rifleman')!;
  const b = s.units.find((u) => u.side === 'red' && u.classId === 'rifleman')!;
  isolate(s, [a, b]);
  a.status = b.status = 'active';
  s.turn.side = 'blue';
  a.ap = 100;
  // Порожня трав'яна галявина.
  for (const row of s.map.cells[0]) for (const c of row) { c.terrain = 'grass'; c.object = null; c.elevation = 0; delete c.edges; delete c.vehicle; }
  place(a, { x: 5, y: 20, z: 0 });
  place(b, { x: 5, y: 10, z: 0 });
  a.facing = 0;
  b.facing = 4;
  a.stats.perception = b.stats.perception = 50;
  a.exposed = b.exposed = false;
  s.contacts.red = {};
  s.contacts.blue = {};
  return { m, s, a, b };
}

describe('маскування й засідки', () => {
  it('лежачого в траві не видно з 10 клітинок, стоячого видно; біг і стрільба демаскують; впритул видно', () => {
    const { s, a, b } = duel();
    a.stance = 'standing';
    expect(canSee(s, b, a).seen).toBe(true);
    a.stance = 'prone';
    expect(canSee(s, b, a).seen).toBe(false);
    const hidden = stealthOf(s, a);
    a.exposed = true;
    expect(stealthOf(s, a)).toBeLessThan(hidden);
    expect(canSee(s, b, a).seen).toBe(true);
    a.exposed = false;
    place(b, { x: 5, y: 19, z: 0 });
    expect(canSee(s, b, a).seen).toBe(true);
  });

  it('акуратний рух зберігає маскування, звичайний — ні; на початку свого ходу відновлюється', () => {
    const { m, a } = duel();
    expect(m.dispatch({ type: 'move', unitId: a.id, to: { x: 6, y: 20, z: 0 }, mode: 'careful' }).ok).toBe(true);
    expect(a.exposed).toBe(false);
    m.dispatch({ type: 'move', unitId: a.id, to: { x: 5, y: 20, z: 0 }, mode: 'standard' });
    expect(a.exposed).toBe(true);
    m.dispatch({ type: 'endTurn' });
    m.dispatch({ type: 'endTurn' });
    expect(a.exposed).toBe(false);
  });

  it('засідка: +15% лише для першого пострілу, поки ворог не знає про стрільця', () => {
    const { m, s, a, b } = duel();
    s.contacts.blue[b.id] = { unitId: b.id, pos: { ...b.pos! }, visible: true, identified: true, lastSeenTurn: s.turn.turn };
    expect(isAmbush(s, a, b)).toBe(true);
    const has = () => estimateHit(s, a, b, 'snap').factors.some((f) => f.label.startsWith('Засідка'));
    expect(has()).toBe(true);
    a.inventory.primary!.mods = [];
    b.health = b.stats.health = 500;
    expect(m.dispatch({ type: 'fire', unitId: a.id, target: { unitId: b.id }, mode: 'snap' } as never).ok).toBe(true);
    expect(a.exposed).toBe(true);
    expect(has()).toBe(false);
  });
});
