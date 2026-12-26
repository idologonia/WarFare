import { describe, expect, it } from 'vitest';
import { ARM, LEG, aimPose, handTargets, lerpPose, movePose, poseFor, rotate, solveLimb, type Pose, type V3 } from '@/rendering/pose';

const stances = ['standing', 'crouched', 'prone'] as const;
const gap = (p: Pose, side: 'l' | 'r') => {
  const x = side === 'l' ? -ARM.x : ARM.x;
  const h = handTargets(p)[side];
  return Math.max(0, Math.hypot(h[0] - x, h[1] - ARM.y, h[2]) - ARM.upper - ARM.fore - ARM.clavicle);
};

describe('пози бійця', () => {
  it('двосуглобова кінцівка дістає до цілі, а суглоб згинається до полюса', () => {
    const from: V3 = [0, 0.5, 0];
    const to: V3 = [0.05, 0.1, 0.2];
    const r = solveLimb(from, to, 0.25, 0.245, [0, 0, 1]);
    const end = from.map((c, i) => c + r.u[i] * 0.25 + r.l[i] * 0.245);
    end.forEach((c, i) => expect(c).toBeCloseTo(to[i], 5));
    expect(from[2] + r.u[2] * 0.25).toBeGreaterThan(to[2] / 2);
  });

  it('у всіх позах зі зброєю кисті дістають до неї', () => {
    for (const st of stances) {
      for (const p of [poseFor(st, 'high'), poseFor(st, 'low'), aimPose(st, 0), aimPose(st, 0.4), aimPose(st, -0.4)]) {
        expect(gap(p, 'r'), `${st} права`).toBeLessThan(0.01);
        expect(gap(p, 'l'), `${st} ліва`).toBeLessThan(0.05);
      }
    }
  });

  it('у прицілюванні ствол дивиться вперед, лежачи — теж', () => {
    for (const st of stances) {
      const p = aimPose(st, 0);
      const dir = rotate(rotate(rotate([0, 0, 1], p.gunRot), p.torso), [p.bodyRot, 0, 0]);
      expect(dir[2], st).toBeGreaterThan(0.97);
    }
  });

  it('хода циклічна, стопи не йдуть під землю й не відриваються від тазу', () => {
    for (const mode of ['fast', 'standard', 'careful'] as const)
      for (let f = 0; f < 1; f += 0.05) {
        const p = movePose('standing', mode, 'low', f);
        const q = movePose('standing', mode, 'low', f + 1);
        expect(p.footL[2]).toBeCloseTo(q.footL[2], 5);
        for (const [x, foot] of [[-LEG.x, p.footL], [LEG.x, p.footR]] as const) {
          expect(foot[1]).toBeGreaterThanOrEqual(0);
          expect(Math.hypot(foot[0] - x, foot[1] - p.hipsY, foot[2])).toBeLessThan(0.56);
        }
      }
  });

  it('проміжна поза — між крайніми', () => {
    const a = poseFor('standing', 'low');
    const b = poseFor('prone', 'high');
    expect(lerpPose(a, b, 0)).toEqual(a);
    expect(lerpPose(a, b, 0.5).bodyRot).toBeCloseTo(Math.PI / 4);
  });
});
