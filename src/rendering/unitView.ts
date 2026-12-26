import { itemDef } from '@/content';
import type { Stance, Unit, WeaponDefinition, WeaponState } from '@/game/types';
import { Mesh, Quaternion, TransformNode, Vector3, type Scene, type StandardMaterial } from './babylon';
import { ARM, LEG, handTargets, poseFor, solveLimb, type Pose, type V3 } from './pose';
import { GeoBuilder, hex, shade, type RGB } from './geo';
import { buildWeaponGeo } from './weaponGeo';
import type { UnitLook } from './uniform';
import { uniformTile } from './camo';

const SKIN = ['#e8c39e', '#d4a373', '#a87449', '#7a4e2d'];
const HAIR = ['#2b2118', '#4a3524', '#7a5a35', '#1a1a1a', '#8a7a6a'];
export const SIDE_COLOR: Record<string, string> = { blue: '#3d82e8', red: '#e5463b' };
/** Колір спорядження (плитоноска, підсумки, рюкзак) за стороною. */
const GEAR: Record<string, string> = { blue: '#7d6847', red: '#4f5438' };
const CAMO_SCALE = 1.15;

/** Вигляд за замовчуванням (без фракції): за стороною. */
function defaultLook(u: Unit): UnitLook & { civilian?: boolean } {
  const t = uniformTile(u.side === 'red' ? 'emr' : 'multicam');
  return { jacket: t, pants: t, helmetCover: t, helmet: u.side === 'red' ? '6b47' : 'highcut', headgear: 'none', gear: GEAR[u.side] };
}

/** Частина моделі: сітка з точкою обертання у початку координат вузла. */
function part(scene: Scene, mat: StandardMaterial, parent: TransformNode, name: string, build: (g: GeoBuilder) => void): Mesh {
  const g = new GeoBuilder();
  g.smooth = true;
  build(g);
  const m = g.build(name, scene, mat);
  m.parent = parent;
  return m;
}

/** Кінцівка з двох частин: точка кріплення й суглоб (коліно/лікоть). */
interface Limb {
  pivot: TransformNode;
  joint: TransformNode;
}

export interface UnitModel {
  root: TransformNode;
  body: TransformNode;
  hips: TransformNode;
  legL: Limb;
  legR: Limb;
  armL: Limb;
  armR: Limb;
  torso: TransformNode;
  head: TransformNode;
  weapon: TransformNode;
  /** Магазин на зброї (окрема сітка — для перезаряджання). */
  mag: Mesh;
  meshes: Mesh[];
  pool: Mesh;
  hit: Mesh;
  /** Поточна поза (для плавних переходів). */
  pose: Pose;
}

const WHITE: RGB = [1, 1, 1];

/**
 * Модель бійця: реалістичні пропорції (ноги ≈ половина зросту, вужчі плечі, менша голова),
 * округлі кінцівки з багатогранних призм. Форма — з атласу (куртка й штани можуть різнитися),
 * однотонне спорядження, кольорові пов'язки сторони.
 */
export function buildUnitModel(scene: Scene, mat: StandardMaterial, u: Unit, look?: UnitLook): UnitModel {
  const L = look ?? defaultLook(u);
  const root = new TransformNode(`unit_${u.id}`, scene);
  const body = new TransformNode('body', scene);
  body.parent = root;
  // Індивідуальна статура: зріст і ширина трохи різняться в кожного бійця.
  let hs = 2166136261;
  for (const ch of u.id + u.name) hs = Math.imul(hs ^ ch.charCodeAt(0), 16777619);
  const r1 = ((hs >>> 0) % 1000) / 1000;
  const r2 = ((hs >>> 10) % 1000) / 1000;
  body.scaling.set(0.95 + r2 * 0.1, 0.94 + r1 * 0.12, 0.95 + r2 * 0.1);
  const side = hex(SIDE_COLOR[u.side]);
  const gear = hex(L.gear);
  const gearDark = shade(gear, 0.78);
  const skin = hex(SKIN[u.appearance.skin % SKIN.length]);
  const hair = hex(HAIR[u.appearance.hair % HAIR.length]);
  const boots: RGB = [0.17, 0.14, 0.11];
  const black: RGB = [0.09, 0.09, 0.1];
  const gloves: RGB = [0.2, 0.19, 0.16];
  const meshes: Mesh[] = [];
  const reg = (m: Mesh) => {
    m.metadata = { unitId: u.id };
    meshes.push(m);
    return m;
  };
  /** Увімкнути візерунок тайла атласу (або вимкнути — однотонні деталі). */
  const camo = (g: GeoBuilder, tile: number | false) => {
    g.camo = tile === false ? null : CAMO_SCALE;
    g.tile = tile === false ? null : tile;
  };
  const V = Math.PI / 2; // призма вертикально

  const hips = new TransformNode('hips', scene);
  hips.parent = body;
  hips.position.y = 0.5;

  // ---- Ноги: стегно, коліно, гомілка, черевик ----
  /** Вузол суглоба; геометрія нижньої частини лишається в координатах кінцівки, тож сітку зсуваємо назад. */
  const jointAt = (parent: TransformNode, y: number, name: string) => {
    const j = new TransformNode(name, scene);
    j.parent = parent;
    j.position.y = y;
    return j;
  };
  const leg = (x: number): Limb => {
    const n = new TransformNode('legPivot', scene);
    n.parent = hips;
    n.position.x = x;
    const knee = jointAt(n, -LEG.upper, 'knee');
    reg(
      part(scene, mat, n, 'thigh', (g) => {
        camo(g, L.pants);
        g.prism(0, -0.125, 0.004, 0.155, 0.165, 0.25, 12, WHITE, V); // стегно
        g.ellipsoid(0, -0.25, 0.004, 0.068, 0.06, 0.072, WHITE, 12, 7); // коліно
        camo(g, false);
        if (u.inventory.extraArmor?.some((a) => a.defId === 'leg_guards')) g.box(0, -0.13, 0.085, 0.14, 0.16, 0.035, gear);
        if (x < 0 && !L.civilian) g.box(-0.08, -0.11, 0.015, 0.03, 0.1, 0.09, gearDark); // кишеня
      }),
    );
    const shin = reg(
      part(scene, mat, knee, 'shin', (g) => {
        camo(g, L.pants);
        g.prism(0, -0.355, 0, 0.125, 0.135, 0.21, 12, WHITE, V); // гомілка
        camo(g, false);
        g.ellipsoid(0, -0.255, 0.064, 0.05, 0.045, 0.028, black, 10, 6); // наколінник
        g.prism(0, -0.445, 0.0, 0.13, 0.1, 0.17, 10, boots); // черевик
        g.ellipsoid(0, -0.452, 0.085, 0.064, 0.048, 0.07, boots, 12, 7); // носок
        g.box(0, -0.492, 0.03, 0.135, 0.018, 0.235, shade(boots, 0.55)); // підошва
      }),
    );
    shin.position.y = LEG.upper;
    return { pivot: n, joint: knee };
  };
  const legL = leg(-LEG.x);
  const legR = leg(LEG.x);

  // ---- Тулуб, голова, шолом ----
  const torso = new TransformNode('torso', scene);
  torso.parent = hips;
  const armorId = u.inventory.armor?.defId ?? null;
  reg(
    part(scene, mat, torso, 'torso', (g) => {
      camo(g, L.pants);
      g.prism(0, 0.055, 0, 0.3, 0.19, 0.12, 12, WHITE, V); // таз
      camo(g, L.jacket);
      g.prism(0, 0.17, 0, 0.305, 0.195, 0.13, 12, WHITE, V); // живіт
      g.prism(0, 0.32, 0.005, 0.345, 0.215, 0.2, 12, WHITE, V); // груди
      for (const x of [-0.16, 0.16]) g.ellipsoid(x, 0.405, 0, 0.075, 0.07, 0.08, WHITE, 12, 8); // плечі (дельти)
      g.ellipsoid(0, 0.425, 0, 0.17, 0.05, 0.1, WHITE, 14, 7); // трапеції
      camo(g, false);
      if (u.inventory.rig) {
        // Пояс рейнджера з підсумками.
        g.prism(0, 0.03, 0, 0.33, 0.22, 0.07, 8, gearDark, V);
        for (const x of [-0.12, 0.12]) g.chamferBox(x, 0.03, 0.115, 0.07, 0.085, 0.045, gear, 0.014);
        g.chamferBox(0.17, 0.02, -0.04, 0.045, 0.1, 0.1, gear, 0.014); // аптечка
        g.box(0, 0.03, 0.118, 0.06, 0.045, 0.02, [0.55, 0.5, 0.4]); // пряжка
      } else g.prism(0, 0.03, 0, 0.31, 0.2, 0.035, 8, [0.2, 0.17, 0.12], V); // звичайний ремінь
      if (armorId === 'plate_carrier') {
        // Плитоноска: передня й задня плити, камербанд, підсумки, адмін-панель.
        g.chamferBox(0, 0.29, 0.085, 0.29, 0.28, 0.06, gear, 0.014);
        g.chamferBox(0, 0.29, -0.085, 0.29, 0.28, 0.06, gear, 0.014);
        g.prism(0, 0.22, 0, 0.36, 0.23, 0.14, 8, gearDark, V); // камербанд
        for (const x of [-0.105, 0.105]) g.chamferBox(x, 0.445, 0, 0.065, 0.035, 0.22, gearDark, 0.014); // лямки
        for (const x of [-0.095, 0, 0.095]) {
          g.chamferBox(x, 0.2, 0.135, 0.08, 0.12, 0.045, shade(gear, 1.08), 0.014);
          g.chamferBox(x, 0.262, 0.137, 0.08, 0.018, 0.048, gearDark, 0.014);
        }
        g.chamferBox(0, 0.35, 0.122, 0.15, 0.065, 0.025, gearDark, 0.014);
        g.box(0, 0.354, 0.136, 0.09, 0.032, 0.005, side);
        g.chamferBox(0, 0.4, -0.12, 0.11, 0.05, 0.02, gearDark, 0.014); // ручка евакуації
      } else if (armorId) {
        // РПС із балістичним захистом: нагрудник, два ряди підсумків, X-лямки на спині.
        g.chamferBox(0, 0.23, 0.09, 0.3, 0.2, 0.05, gear, 0.014);
        for (const x of [-0.105, -0.035, 0.035, 0.105]) {
          g.chamferBox(x, 0.16, 0.125, 0.062, 0.085, 0.035, shade(gear, 1.1), 0.014);
          g.chamferBox(x, 0.255, 0.125, 0.062, 0.075, 0.035, shade(gear, 0.95), 0.014);
        }
        g.chamferBox(-0.095, 0.39, 0.07, 0.045, 0.13, 0.025, gearDark, 0.014);
        g.chamferBox(0.095, 0.39, 0.07, 0.045, 0.13, 0.025, gearDark, 0.014);
        g.box(0, 0.29, -0.11, 0.045, 0.3, 0.018, gearDark, 1, 0.6);
        g.box(0, 0.29, -0.11, 0.045, 0.3, 0.018, gearDark, 1, -0.6);
        g.chamferBox(-0.165, 0.15, 0, 0.04, 0.11, 0.13, gearDark, 0.014); // бічний підсумок
        g.box(0, 0.34, 0.115, 0.08, 0.028, 0.005, side);
      } else {
        g.box(0.11, 0.37, 0.108, 0.07, 0.045, 0.01, side); // нашивка сторони на куртці
      }
      if (u.inventory.secondary && itemDef<WeaponDefinition>(u.inventory.secondary.defId).category === 'launcher') {
        // Труба гранатомета за спиною.
        const tube: RGB = [0.27, 0.3, 0.2];
        g.prism(0.05, 0.38, -0.2, 0.08, 0.08, 0.62, 10, tube, V - 0.35);
        g.prism(0.12, 0.66, -0.26, 0.11, 0.11, 0.12, 8, [0.3, 0.35, 0.25], V - 0.35); // постріл
      }
      const extra = new Set((u.inventory.extraArmor ?? []).map((a) => a.defId));
      if (extra.has('neck_guard')) g.prism(0, 0.465, 0.01, 0.2, 0.2, 0.06, 10, gearDark, V);
      if (extra.has('groin_guard')) g.chamferBox(0, -0.05, 0.11, 0.13, 0.11, 0.035, gear, 0.014);
      if (extra.has('side_plates')) {
        g.chamferBox(-0.18, 0.23, 0, 0.035, 0.18, 0.15, gear, 0.014);
        g.chamferBox(0.18, 0.23, 0, 0.035, 0.18, 0.15, gear, 0.014);
      }
      if (u.inventory.backpack) {
        g.prism(0, 0.27, -0.185, 0.25, 0.13, 0.3, 8, shade(gear, 0.92), V);
        g.chamferBox(0, 0.41, -0.19, 0.2, 0.045, 0.13, gearDark, 0.014);
        g.chamferBox(0, 0.19, -0.255, 0.17, 0.11, 0.03, gearDark, 0.014); // кишеня рюкзака
      }
      // Відмінності класів — щоб бійця можна було впізнати на полі.
      switch (u.classId) {
        case 'medic':
          g.box(0.19, 0.08, -0.02, 0.07, 0.13, 0.15, [0.35, 0.33, 0.22]);
          g.box(0.227, 0.08, -0.02, 0.004, 0.045, 0.045, [0.8, 0.1, 0.1]);
          break;
        case 'mg1':
        case 'mg2':
          g.box(0.185, 0.1, 0.02, 0.065, 0.11, 0.15, [0.28, 0.3, 0.22]);
          for (let i = 0; i < 7; i++) g.box(-0.11 + i * 0.037, 0.43 - i * 0.043, 0.13, 0.028, 0.028, 0.02, [0.75, 0.6, 0.25]);
          break;
        case 'droneOperator':
          g.box(0.08, 0.55, -0.22, 0.012, 0.35, 0.012, [0.12, 0.12, 0.12]);
          g.box(-0.08, 0.5, -0.22, 0.012, 0.25, 0.012, [0.12, 0.12, 0.12]);
          g.box(0, 0.16, 0.16, 0.15, 0.075, 0.045, [0.15, 0.15, 0.16]);
          g.box(0, 0.19, 0.185, 0.11, 0.045, 0.005, [0.25, 0.45, 0.6]);
          break;
        case 'scout':
          g.prism(0, 0.2, 0.15, 0.11, 0.05, 0.05, 8, [0.13, 0.13, 0.12], 0, V);
          g.box(-0.16, 0.33, -0.12, 0.055, 0.09, 0.045, [0.15, 0.16, 0.14]);
          g.box(-0.16, 0.48, -0.12, 0.01, 0.22, 0.01, [0.1, 0.1, 0.1]);
          break;
        case 'marksman':
          for (let i = 0; i < 5; i++) g.prism(-0.15 + i * 0.075, 0.44, -0.02 + (i % 2) * 0.03, 0.05, 0.05, 0.07, 6, shade(gear, 0.8 + (i % 3) * 0.1), V);
          break;
      }
    }),
  );

  // ---- Шия й голова (окремий вузол — щоб дивитися вперед незалежно від корпусу) ----
  const head = jointAt(torso, 0.47, 'head');
  const headMesh = reg(
    part(scene, mat, head, 'head', (g) => {
      g.prism(0, 0.495, 0.005, 0.085, 0.09, 0.07, 12, skin, V); // шия
      g.ellipsoid(0, 0.612, 0.008, 0.074, 0.09, 0.084, skin, 16, 10); // голова
      g.ellipsoid(0, 0.55, 0.03, 0.055, 0.032, 0.055, skin, 12, 6); // щелепа
      g.box(0, 0.6, 0.095, 0.025, 0.04, 0.02, shade(skin, 0.92)); // ніс
      g.box(-0.035, 0.622, 0.085, 0.025, 0.012, 0.006, [0.16, 0.13, 0.1]); // очі
      g.box(0.035, 0.622, 0.085, 0.025, 0.012, 0.006, [0.16, 0.13, 0.1]);
      g.box(0, 0.642, 0.087, 0.1, 0.01, 0.006, hair); // брови
      for (const x of [-0.077, 0.077]) g.box(x, 0.605, 0.0, 0.012, 0.04, 0.03, shade(skin, 0.9)); // вуха
      if (u.appearance.face % 3 === 0) g.ellipsoid(0, 0.565, 0.025, 0.07, 0.05, 0.068, hair, 14, 7, 0, 0.6); // борода
      else if (u.appearance.face % 3 === 1) g.box(0, 0.572, 0.088, 0.065, 0.015, 0.01, hair); // вуса
      g.ellipsoid(0, 0.618, -0.006, 0.078, 0.092, 0.084, hair, 16, 9, 0.5, 1, 0); // волосся/потилиця
      const mounts = (u.inventory.helmetMounts ?? []).map((m) => m.defId);
      if (u.inventory.helmet) {
        camo(g, L.helmetCover);
        if (L.helmet === 'ssh68') {
          // Радянська каска СШ-68: висока куля з невеликими полями.
          g.ellipsoid(0, 0.632, 0.0, 0.107, 0.122, 0.115, WHITE, 18, 9, 0.5, 1);
          g.prism(0, 0.632, 0.0, 0.235, 0.25, 0.014, 18, WHITE, V); // поля
        } else {
          g.ellipsoid(0, 0.645, -0.005, 0.103, 0.105, 0.112, WHITE, 18, 9, 0.5, 1); // купол
          if (L.helmet === '6b47') g.ellipsoid(0, 0.65, -0.008, 0.107, 0.13, 0.117, WHITE, 18, 9, 0.38, 0.52); // довші боки «Ратника»
        }
        camo(g, false);
        if (L.helmet !== 'ssh68') {
          g.box(-0.103, 0.67, 0.0, 0.016, 0.03, 0.15, black); // рейки
          g.box(0.103, 0.67, 0.0, 0.016, 0.03, 0.15, black);
          g.box(-0.1, 0.6, 0.0, 0.04, 0.07, 0.07, black); // навушники
          g.box(0.1, 0.6, 0.0, 0.04, 0.07, 0.07, black);
          g.box(0, 0.705, 0.1, 0.05, 0.035, 0.02, black); // кріплення ПНБ
          g.box(0, 0.7, -0.1, 0.1, 0.035, 0.012, side); // мітка сторони
        }
        g.box(-0.08, 0.55, 0.04, 0.01, 0.11, 0.01, black, 1, 0, 0.3); // підборідний ремінь
        g.box(0.08, 0.55, 0.04, 0.01, 0.11, 0.01, black, 1, 0, 0.3);
        // ПНБ: опущений — перед очима, відкинутий — догори на кріпленні.
        const ny = u.nvgUp ? 0.745 : 0.64;
        const nz = u.nvgUp ? 0.095 : 0.135;
        const nh = u.nvgUp ? 0.07 : 0.045;
        const nd = u.nvgUp ? 0.045 : 0.07;
        if (mounts.includes('nvg_mono')) g.prism(0.035, ny, nz, 0.045, nh, nd, 8, [0.1, 0.12, 0.1]);
        if (mounts.includes('nvg_bino')) for (const x of [-0.033, 0.033]) g.prism(x, ny, nz, 0.042, nh, nd, 8, [0.1, 0.12, 0.1]);
        if (mounts.includes('flashlight')) {
          g.prism(0.118, 0.675, 0.04, 0.035, 0.035, 0.085, 8, black);
          g.prism(0.118, 0.675, 0.084, 0.028, 0.028, 0.004, 8, [1, 0.95, 0.7]);
        }
      } else if (u.classId === 'driver') {
        g.ellipsoid(0, 0.64, -0.008, 0.1, 0.11, 0.108, [0.18, 0.17, 0.15], 16, 9, 0.42, 1); // шоломофон
      } else if (L.headgear === 'cap') {
        camo(g, L.jacket);
        g.ellipsoid(0, 0.655, 0.0, 0.085, 0.07, 0.092, WHITE, 16, 8, 0.5, 1);
        camo(g, false);
        g.box(0, 0.665, 0.11, 0.13, 0.012, 0.07, shade(gear, 0.6)); // козирок
      } else if (L.headgear === 'beanie') {
        g.ellipsoid(0, 0.645, -0.005, 0.085, 0.1, 0.092, shade(gear, 0.7), 16, 9, 0.48, 1); // в'язана шапка
      } else if (L.headgear === 'ushanka') {
        const fur: RGB = [0.32, 0.26, 0.2];
        g.ellipsoid(0, 0.648, -0.005, 0.098, 0.11, 0.104, [0.25, 0.27, 0.2], 16, 9, 0.5, 1);
        g.prism(0, 0.655, -0.005, 0.205, 0.22, 0.04, 16, fur, V); // хутряний відворот
        for (const x of [-0.09, 0.09]) g.ellipsoid(x, 0.6, 0.0, 0.025, 0.055, 0.055, fur, 10, 6); // вуха шапки
      } else {
        g.ellipsoid(0, 0.625, -0.006, 0.08, 0.094, 0.087, hair, 16, 9, 0.55, 1); // зачіска
      }
    }),
  );

  headMesh.position.y = -0.47;

  // ---- Руки: плече, лікоть, передпліччя, кисть ----
  const arm = (x: number): Limb => {
    const n = new TransformNode('armPivot', scene);
    n.parent = torso;
    n.position.set(x, ARM.y, 0);
    const elbow = jointAt(n, -ARM.upper, 'elbow');
    reg(
      part(scene, mat, n, 'upperArm', (g) => {
        camo(g, L.jacket);
        g.prism(0, -0.1, 0, 0.1, 0.105, 0.2, 12, WHITE, V);
        camo(g, false);
        g.prism(0, -0.05, 0, 0.108, 0.113, 0.05, 8, side, V); // пов'язка сторони
        if (u.classId === 'medic') {
          g.box(x > 0 ? 0.053 : -0.053, -0.12, 0, 0.004, 0.06, 0.06, [0.92, 0.92, 0.9]);
          g.box(x > 0 ? 0.056 : -0.056, -0.12, 0, 0.004, 0.045, 0.014, [0.8, 0.1, 0.1]);
          g.box(x > 0 ? 0.056 : -0.056, -0.12, 0, 0.004, 0.014, 0.045, [0.8, 0.1, 0.1]);
        }
        if (u.inventory.extraArmor?.some((a) => a.defId === 'shoulder_guards')) g.prism(0, -0.03, 0, 0.13, 0.135, 0.11, 8, gear, V);
        if (!L.civilian) g.prism(0, -0.19, -0.005, 0.105, 0.11, 0.045, 8, shade(gear, 0.85), V); // налокітник
        g.ellipsoid(0, -0.19, 0.0, 0.054, 0.05, 0.056, shade(gear, 0.85), 10, 6); // лікоть
      }),
    );
    const fore = reg(
      part(scene, mat, elbow, 'forearm', (g) => {
        camo(g, L.jacket);
        g.prism(0, -0.28, 0.005, 0.09, 0.095, 0.17, 12, WHITE, V);
        camo(g, false);
        g.ellipsoid(0, -0.38, 0.008, 0.04, 0.048, 0.044, gloves, 12, 7); // кисть
        g.box(0, -0.405, 0.035, 0.065, 0.04, 0.03, shade(gloves, 1.3)); // пальці
      }),
    );
    fore.position.y = ARM.upper;
    return { pivot: n, joint: elbow };
  };
  const armL = arm(-ARM.x);
  const armR = arm(ARM.x);

  // ---- Зброя ----
  const weapon = new TransformNode('weapon', scene);
  weapon.parent = torso;
  const magG = new GeoBuilder();
  magG.smooth = true;
  reg(
    part(scene, mat, weapon, 'weapon', (g) => {
      if (u.inventory.primary) buildWeaponGeo(g, u.inventory.primary.defId, u.inventory.primary.mods, u.inventory.primary.magazine?.defId ?? null, magG);
    }),
  );
  const mag = reg(magG.build('mag', scene, mat));
  mag.parent = weapon;

  const pool = new GeoBuilder().box(0, 0.015, 0, 0.7, 0.01, 0.55, [0.42, 0.04, 0.04]).build('pool', scene, mat);
  pool.parent = root;
  pool.setEnabled(false);
  pool.isPickable = false;

  // Невидима зона для вибору кліком (більша за модель).
  const hit = new GeoBuilder().box(0, 0.55, 0, 0.8, 1.1, 0.8, WHITE).build('hit', scene, mat);
  hit.parent = root;
  hit.visibility = 0;
  hit.metadata = { unitId: u.id, hitbox: true };

  // Контурні лінії вимкнено: дорогі на рендері, округлі форми й світло дають достатній силует.


  const model: UnitModel = { root, body, hips, legL, legR, armL, armR, torso, head, weapon, mag, meshes, pool, hit, pose: poseFor('standing', 'low') };
  setPose(model, model.pose);
  return model;
}

const DOWN = new Vector3(0, -1, 0);
const tmpInv = new Quaternion();
const tmpVec = new Vector3();

/** Спрямувати кінцівку: верхня частина вздовж u, нижня — вздовж l (обидві в просторі батька). */
function aimLimb(limb: Limb, u: V3, l: V3): void {
  const q = (limb.pivot.rotationQuaternion ??= new Quaternion());
  Quaternion.FromUnitVectorsToRef(DOWN, tmpVec.set(u[0], u[1], u[2]), q);
  Quaternion.InverseToRef(q, tmpInv);
  const local = new Vector3(l[0], l[1], l[2]).applyRotationQuaternionInPlace(tmpInv).normalize();
  Quaternion.FromUnitVectorsToRef(DOWN, local, (limb.joint.rotationQuaternion ??= new Quaternion()));
}

/** Виставити позу: вузли тіла, а руки й ноги — за цілями кистей і стоп. */
export function setPose(m: UnitModel, p: Pose): void {
  m.pose = p;
  m.body.rotation.x = p.bodyRot;
  m.body.position.set(...p.body);
  m.hips.position.y = p.hipsY;
  m.torso.rotation.set(...p.torso);
  m.head.rotation.set(p.head[0], p.head[1], 0);
  m.weapon.position.set(...p.gun);
  m.weapon.rotation.set(...p.gunRot);
  for (const [limb, foot, sx] of [[m.legL, p.footL, -1], [m.legR, p.footR, 1]] as const) {
    const r = solveLimb([sx * LEG.x, p.hipsY, 0], foot, LEG.upper, LEG.fore, [sx * (1.1 - p.knee), 0, p.knee]);
    aimLimb(limb, r.u, r.l);
  }
  const hands = handTargets(p);
  for (const [limb, hand, sx] of [[m.armL, hands.l, -1], [m.armR, hands.r, 1]] as const) {
    let from: V3 = [sx * ARM.x, ARM.y, 0];
    const pole: V3 = [sx * 0.6, -1, -0.25];
    let r = solveLimb(from, hand, ARM.upper, ARM.fore, pole);
    // Ключиця: якщо ціль задалеко, плече трохи подається до неї.
    const ext = Math.max(0, Math.min(ARM.clavicle, r.dist - ARM.upper - ARM.fore));
    if (ext > 0) {
      from = [from[0] + r.dir[0] * ext, from[1] + r.dir[1] * ext, from[2] + r.dir[2] * ext];
      r = solveLimb(from, hand, ARM.upper, ARM.fore, pole);
    }
    limb.pivot.position.set(...from);
    aimLimb(limb, r.u, r.l);
  }
}

/** Видимість зброї, калюжа, зона кліку — за станом (без пози). */
export function applyFlags(m: UnitModel, stance: Stance, status: Unit['status']): void {
  const lying = status === 'down' || status === 'dead';
  m.weapon.setEnabled(!lying && status !== 'captured');
  m.pool.setEnabled(status === 'dead');
  m.hit.scaling.set(1, lying || stance === 'prone' ? 0.35 : status === 'captured' ? 0.7 : stance === 'crouched' ? 0.75 : 1, lying ? 1.2 : stance === 'prone' ? 1.3 : 1);
}

/** Поза за станом бійця одразу, без переходу. */
export function applyPose(m: UnitModel, stance: Stance, ws: WeaponState, status: Unit['status'], carrying = false): void {
  applyFlags(m, stance, status);
  setPose(m, poseFor(stance, ws, status, carrying));
}
