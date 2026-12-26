import type { MoveMode, Stance, Unit, WeaponState } from '@/game/types';

/**
 * Пози бійця — чисті дані без рушія. Кисті й стопи задаються цілями, лікті й коліна рахує solveLimb.
 * Осі моделі: +X — правий бік, +Y — вгору, +Z — уперед. Кути — у радіанах.
 */
export type V3 = [number, number, number];

export interface Pose {
  /** Тіло відносно землі (лежачи, падіння). */
  bodyRot: number;
  body: V3;
  hipsY: number;
  /** Нахил уперед, поворот, крен корпусу. */
  torso: V3;
  /** Голова відносно корпусу: нахил, поворот. */
  head: [number, number];
  /** Зброя у просторі корпусу. */
  gun: V3;
  gunRot: V3;
  /** Кисті у просторі корпусу, коли не тримають зброю. */
  handL: V3;
  handR: V3;
  /** 1 — кисть на зброї, 0 — вільна. */
  gripL: number;
  gripR: number;
  /** Стопи у просторі тіла (y = 0 — земля). */
  footL: V3;
  footR: V3;
  /** Куди дивляться коліна: 1 — уперед, 0 — у боки (лежачи). */
  knee: number;
}

export const ARM = { x: 0.212, y: 0.41, upper: 0.19, fore: 0.195, clavicle: 0.06 };
export const LEG = { x: 0.085, upper: 0.25, fore: 0.245 };
/** Точки хвату у координатах зброї: руків'я й цівка. */
export const GRIP_R: V3 = [0, -0.075, 0.04];
export const GRIP_L: V3 = [0, -0.045, 0.27];

/** Поворот вектора за кутами Ейлера рушія (крен, нахил, поворот). */
export function rotate(v: V3, r: V3): V3 {
  let [x, y, z] = v;
  const cz = Math.cos(r[2]), sz = Math.sin(r[2]);
  [x, y] = [x * cz - y * sz, x * sz + y * cz];
  const cx = Math.cos(r[0]), sx = Math.sin(r[0]);
  [y, z] = [y * cx - z * sx, y * sx + z * cx];
  const cy = Math.cos(r[1]), sy = Math.sin(r[1]);
  [x, z] = [x * cy + z * sy, -x * sy + z * cy];
  return [x, y, z];
}

/** Перевести точку зі «світу перед бійцем» у простір корпусу, повернутого на кут a (стійка півбоком). */
const untwist = (p: V3, a: number): V3 => rotate(p, [0, -a, 0]);

/** Двосуглобова кінцівка: напрямки верхньої й нижньої частин, що досягають цілі (або тягнуться до неї). */
export function solveLimb(from: V3, to: V3, upper: number, lower: number, pole: V3): { u: V3; l: V3; dir: V3; dist: number } {
  const d: V3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const dist = Math.hypot(...d) || 1e-4;
  const dir: V3 = [d[0] / dist, d[1] / dist, d[2] / dist];
  const reach = Math.min(upper + lower - 0.001, Math.max(Math.abs(upper - lower) + 0.02, dist));
  const cosA = Math.max(-1, Math.min(1, (upper * upper + reach * reach - lower * lower) / (2 * upper * reach)));
  const sinA = Math.sqrt(1 - cosA * cosA);
  const k = pole[0] * dir[0] + pole[1] * dir[1] + pole[2] * dir[2];
  const q: V3 = [pole[0] - dir[0] * k, pole[1] - dir[1] * k, pole[2] - dir[2] * k];
  const ql = Math.hypot(...q) || 1;
  const u = dir.map((c, i) => c * cosA + (q[i] / ql) * sinA) as V3;
  const l = dir.map((c, i) => (c * reach - u[i] * upper) / lower) as V3;
  return { u, l, dir, dist };
}

const STAND: Pose = {
  bodyRot: 0, body: [0, 0, 0], hipsY: 0.49, torso: [0, 0, 0], head: [0, 0], gun: [0, 0, 0], gunRot: [0, 0, 0],
  handL: [-0.25, 0.05, 0.06], handR: [0.25, 0.05, 0.06], gripL: 1, gripR: 1, footL: [-0.095, 0, 0.05], footR: [0.1, 0, -0.05], knee: 1,
};

/** Тримання зброї у стійці півбоком: twist — поворот корпусу, pitch — нахил ствола (донизу +). */
function hold(p: Pose, gun: V3, twist: number, pitch: number): void {
  p.torso = [p.torso[0], twist, 0];
  p.head = [-p.torso[0] * 0.8, -twist * 0.9];
  p.gun = untwist(gun, twist);
  p.gunRot = [pitch - p.torso[0], -twist, 0];
}

/** Базова поза за станом бійця. */
export function poseFor(stance: Stance, ws: WeaponState, status: Unit['status'] = 'active', carrying = false): Pose {
  const p = structuredClone(STAND);
  if (status === 'down' || status === 'dead') {
    return { ...p, bodyRot: -Math.PI / 2, body: [0, 0.12, 0.35], hipsY: 0.5, handL: [-0.42, 0.2, 0.0], handR: [0.4, 0.3, 0.02], gripL: 0, gripR: 0, head: [0.1, 0.5], footL: [-0.13, 0.02, 0], footR: [0.12, 0.09, 0.02], knee: 0.6 };
  }
  if (status === 'captured') {
    // На колінах, руки за головою.
    return { ...p, hipsY: 0.29, torso: [0.12, 0, 0], head: [0.25, 0], handL: [-0.07, 0.63, -0.09], handR: [0.07, 0.63, -0.09], gripL: 0, gripR: 0, footL: [-0.09, 0.05, -0.26], footR: [0.09, 0.05, -0.26] };
  }
  if (stance === 'prone') {
    p.bodyRot = Math.PI / 2;
    p.body = [0, 0.13, -0.42];
    p.hipsY = 0.5;
    p.torso = [-0.18, 0, 0];
    p.head = [-0.95, 0];
    p.footL = [-0.17, 0.02, 0];
    p.footR = [0.17, 0.02, 0];
    p.knee = 0;
    p.gun = [0.1, 0.43, 0.05];
    p.gunRot = [-Math.PI / 2 + 0.18, 0, 0];
    return p;
  }
  if (stance === 'crouched') {
    p.hipsY = 0.3;
    p.torso = [0.12, 0, 0];
    p.footL = [-0.1, 0, 0.2];
    p.footR = [0.1, 0.05, -0.24];
  }
  if (carrying) {
    // Обидві руки притримують ношу на плечах, зброя на ремені.
    p.torso = [0.22, 0, 0];
    p.head = [-0.1, 0];
    p.handL = [-0.25, 0.47, 0.16];
    p.handR = [0.25, 0.47, 0.16];
  }
  if (carrying || ws === 'carry') {
    p.gripL = p.gripR = 0;
    p.gun = [0.12, 0.3, -0.16];
    p.gunRot = [-1.3, 0, 0.4];
  } else if (ws === 'high') hold(p, [0.1, 0.4, 0.14], 0.4, 0.05);
  else hold(p, [0.07, 0.31, 0.15], 0.3, 0.6);
  return p;
}

/** Прицілювання: приклад у плечі, ствол на ціль; pitch — вниз +, вгору −. */
export function aimPose(stance: Stance, pitch: number): Pose {
  const p = poseFor(stance, 'high');
  const k = Math.max(-0.7, Math.min(0.7, pitch));
  if (stance === 'prone') {
    p.gunRot = [p.gunRot[0] + Math.max(-0.4, Math.min(0.15, k)), 0, 0];
    return p;
  }
  p.torso[0] += 0.06;
  hold(p, [0.1, 0.46, 0.13], 0.42, k);
  return p;
}

const GAIT = {
  fast: { A: 0.3, lift: 0.17, hips: 0.45, lean: 0.3, bob: 0.05, duty: 0.4, perCell: 0.55 },
  standard: { A: 0.2, lift: 0.08, hips: 0.47, lean: 0.08, bob: 0.02, duty: 0.55, perCell: 0.8 },
  careful: { A: 0.17, lift: 0.07, hips: 0.41, lean: 0.18, bob: 0.01, duty: 0.6, perCell: 0.9 },
  crouched: { A: 0.17, lift: 0.07, hips: 0.36, lean: 0.32, bob: 0.015, duty: 0.58, perCell: 0.9 },
};

/** Скільки циклів кроку припадає на клітинку. */
export const cyclesPerCell = (stance: Stance, mode: MoveMode): number => (stance === 'prone' ? 0.8 : (stance === 'crouched' ? GAIT.crouched : GAIT[mode]).perCell);

/** Поза в русі: phase — у циклах (1 = два кроки). */
export function movePose(stance: Stance, mode: MoveMode, ws: WeaponState, phase: number, carrying = false): Pose {
  const w = phase * Math.PI * 2;
  if (stance === 'prone') {
    // Повзання: навхрест підтягуються лікоть і коліно.
    const p = poseFor('prone', ws);
    const s = Math.sin(w);
    p.footL = [-0.2 - Math.max(0, s) * 0.1, 0.02 + Math.max(0, s) * 0.2, 0];
    p.footR = [0.2 + Math.max(0, -s) * 0.1, 0.02 + Math.max(0, -s) * 0.2, 0];
    p.torso[2] = s * 0.12;
    p.gun[1] += s * 0.04;
    p.handL = [-0.24, 0.62 - s * 0.12, 0.08];
    p.gripL = 0;
    return p;
  }
  const g = stance === 'crouched' ? GAIT.crouched : GAIT[mode];
  const p = poseFor('standing', mode === 'careful' && ws !== 'carry' ? 'high' : ws, 'active', carrying);
  const foot = (off: number): [number, number] => {
    const f = (((phase + off) % 1) + 1) % 1;
    if (f < g.duty) return [0, g.A * (1 - (2 * f) / g.duty)]; // опора: стопа йде назад
    const k = (f - g.duty) / (1 - g.duty);
    return [Math.sin(k * Math.PI) * g.lift, g.A * (-Math.cos(k * Math.PI))]; // перенос уперед
  };
  const [ly, lz] = foot(0);
  const [ry, rz] = foot(0.5);
  p.footL = [-0.085, ly, lz];
  p.footR = [0.085, ry, rz];
  p.hipsY = g.hips;
  p.body = [0, Math.abs(Math.sin(w)) * g.bob, 0];
  const lean = g.lean + (carrying ? 0.15 : 0);
  p.gunRot[0] += p.torso[0] - lean;
  p.torso[0] = lean;
  p.head[0] = -lean * 0.8;
  const sway = Math.sin(w) * (mode === 'fast' ? 0.12 : 0.06);
  p.torso[1] += sway;
  p.head[1] -= sway;
  p.gun[1] += Math.cos(w * 2) * 0.01;
  if (p.gripL === 0 && !carrying) {
    // Зброя на ремені — руки махають у такт кроку.
    const s = Math.sin(w) * (mode === 'fast' ? 0.26 : 0.16);
    const up = mode === 'fast' ? 0.17 : 0.07;
    p.handL = [-0.24, up, 0.06 + s];
    p.handR = [0.24, up, 0.06 - s];
  }
  return p;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Проміжна поза між a та b (t: 0..1). */
export function lerpPose(a: Pose, b: Pose, t: number): Pose {
  const out = {} as Record<string, number | number[]>;
  for (const k of Object.keys(a) as (keyof Pose)[]) {
    const x = a[k];
    const y = b[k];
    out[k] = typeof x === 'number' ? mix(x, y as number, t) : x.map((c, i) => mix(c, (y as number[])[i], t));
  }
  return out as unknown as Pose;
}

/** Кисті у просторі корпусу з урахуванням хвату зброї. */
export function handTargets(p: Pose): { l: V3; r: V3 } {
  const on = (grip: V3): V3 => {
    const v = rotate(grip, p.gunRot);
    return [p.gun[0] + v[0], p.gun[1] + v[1], p.gun[2] + v[2]];
  };
  const m3 = (a: V3, b: V3, t: number) => a.map((c, i) => mix(c, b[i], t)) as V3;
  return { l: m3(p.handL, on(GRIP_L), p.gripL), r: m3(p.handR, on(GRIP_R), p.gripR) };
}
