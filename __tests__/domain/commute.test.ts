import { describe, expect, it } from 'vitest';
import { commuteCycleAmount, commuteWeeklyCost } from '@/domain/finance/commute';

// Cifras ficticias.
const plan = { workDaysPerWeek: 5, busDaysPerWeek: 2, busDayCost: 10_000, altDayCost: 4_000, cap: null };

describe('transporte por días (bus vs. bici)', () => {
  it('suma días en bus y días con el otro medio', () => {
    expect(commuteWeeklyCost(plan)).toBe(2 * 10_000 + 3 * 4_000);
  });

  it('cada 14 días son dos semanas', () => {
    expect(commuteCycleAmount(plan, 'biweekly')).toMatchObject({ amount: 64_000, capped: false });
  });

  it('aplica el tope por ciclo', () => {
    const r = commuteCycleAmount({ ...plan, busDaysPerWeek: 5, cap: 90_000 }, 'biweekly');
    expect(r).toEqual({ amount: 90_000, uncapped: 100_000, weekly: 50_000, capped: true });
  });

  it('no cuenta más días en bus que días de trabajo', () => {
    expect(commuteWeeklyCost({ ...plan, busDaysPerWeek: 9 })).toBe(50_000);
  });

  it('mensual usa 52/12 semanas', () => {
    expect(commuteCycleAmount(plan, 'monthly').amount).toBe(Math.round(32_000 * (52 / 12)));
  });
});
