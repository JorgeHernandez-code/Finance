import { describe, expect, it } from 'vitest';
import {
  buildDebtPayoffPlan,
  normalizeOrder,
  occurrences,
  planGroupOf,
  quincenaOf,
} from '@/domain/finance/debtPlan';
import { toDebtView } from '@/domain/finance/debts';
import type { SnapshotIncomeSource } from '@/domain/finance/snapshot';
import { TODAY, account, debt, recurring, snap } from './fixtures';

// Cifras ficticias.
function income(p: Partial<SnapshotIncomeSource> = {}): SnapshotIncomeSource {
  return {
    id: 'inc-1',
    name: 'Ingreso',
    kind: 'other',
    accountId: 'acc-cop',
    sourceAccountId: null,
    currency: 'COP',
    amount: 1000,
    schedule: 'semimonthly',
    payDay: 30,
    expectedDate: null,
    grossSalary: null,
    healthPct: 4,
    pensionPct: 4,
    transportAllowance: false,
    transportAllowanceOverride: null,
    employmentStart: null,
    contractType: 'unknown',
    integralSalary: false,
    feeAmount: null,
    status: 'active',
    amountIsEstimate: false,
    receivedAt: null,
    notes: null,
    ...p,
  };
}

const base = (extra: Parameters<typeof snap>[0] = {}) =>
  snap({ accounts: [account({ id: 'acc-cop', currency: 'COP' })], ...extra });

describe('quincenas', () => {
  it('divide el mes en 1–15 y 16–fin', () => {
    expect(quincenaOf('2026-02-10')).toEqual({ start: '2026-02-01', end: '2026-02-15', label: '2026-02-15' });
    expect(quincenaOf('2026-02-20')).toEqual({ start: '2026-02-16', end: '2026-02-28', label: '2026-02-28' });
  });

  it('proyecta las fechas de un recurrente dentro de un rango', () => {
    expect(
      occurrences({ billingCycle: 'monthly', nextBillingDate: '2026-10-20' }, '2026-10-16', '2026-12-31')
    ).toEqual(['2026-10-20', '2026-11-20', '2026-12-20']);
    expect(
      occurrences({ billingCycle: 'monthly', nextBillingDate: null }, '2026-10-01', '2026-12-31')
    ).toEqual([]);
  });
});

describe('grupos y orden', () => {
  it('deduce el grupo y respeta el elegido por el usuario', () => {
    expect(planGroupOf(toDebtView(debt({ kind: 'utility' }), TODAY))).toBe('essential');
    expect(planGroupOf(toDebtView(debt({ interestRate: 2, interestRatePeriod: 'monthly' }), TODAY))).toBe(
      'interest'
    );
    expect(planGroupOf(toDebtView(debt({ kind: 'family' }), TODAY))).toBe('family');
    expect(planGroupOf(toDebtView(debt({ nextPaymentDate: '2026-09-01' }), TODAY))).toBe('overdue');
    expect(planGroupOf(toDebtView(debt({ kind: 'family', planGroup: 'demanding' }), TODAY))).toBe(
      'demanding'
    );
  });

  it('normaliza un orden parcial o inválido', () => {
    expect(normalizeOrder(['family', 'nope', 'family'])).toEqual([
      'family',
      'overdue',
      'essential',
      'interest',
      'demanding',
      'other',
    ]);
  });
});

describe('plan de pago por quincena', () => {
  it('reparte lo libre entre deudas en orden de prioridad y dice cuánto se puede gastar', () => {
    const s = base({
      incomeSources: [income({ amount: 2000 })], // 1.000 por quincena
      recurring: [recurring({ amount: 200, nextBillingDate: '2026-10-20' })],
      debts: [
        debt({ id: 'fam', creditorName: 'Familiar', kind: 'family', remainingBalance: 500 }),
        debt({
          id: 'urg',
          creditorName: 'Urgente',
          kind: 'personal_loan',
          priority: 'high',
          remainingBalance: 300,
        }),
      ],
    });
    const plan = buildDebtPayoffPlan(s, { share: 0.5 });
    const cop = plan.byCurrency.find((c) => c.currency === 'COP')!;
    const q1 = cop.quincenas[0]!; // 15 oct: entra 1.000, sin recurrentes
    expect(q1.income).toBe(1000);
    expect(q1.free).toBe(1000);
    expect(q1.toDebts).toBe(500);
    expect(q1.canSpend).toBe(500);
    // Primero la deuda con un tercero que exige pago, después la familiar.
    expect(q1.payments.map((p) => p.name)).toEqual(['Urgente', 'Familiar']);
    const q2 = cop.quincenas[1]!; // 16–31 oct: recurrente de 200
    expect(q2.recurring).toBe(200);
    expect(q2.free).toBe(800);
    expect(cop.debts.map((d) => [d.name, d.position])).toEqual([
      ['Urgente', 1],
      ['Familiar', 2],
    ]);
    expect(cop.allPaidDate).toBe('2026-10-31');
  });

  it('una cuota enlazada a un recurrente se cuenta una vez y termina con la deuda', () => {
    const s = base({
      incomeSources: [income({ amount: 2000 })],
      debts: [debt({ id: 'cuotas', creditorName: 'Cuotas', remainingBalance: 250, kind: 'friend' })],
      recurring: [
        recurring({ amount: 100, debtId: 'cuotas', kind: 'loan_installment', nextBillingDate: '2026-10-20' }),
      ],
    });
    const cop = buildDebtPayoffPlan(s, { share: 0, show: 8 }).byCurrency[0]!;
    const fixed = cop.quincenas.flatMap((q) =>
      q.payments.filter((p) => p.type === 'fixed').map((p) => p.amount)
    );
    expect(fixed).toEqual([100, 100, 50]);
    expect(cop.quincenas.every((q) => q.recurring === 0)).toBe(true);
    expect(cop.debts[0]!.payoffDate).toBe('2026-12-31');
  });

  it('no programa deudas con saldo desconocido ni mezcla monedas', () => {
    const s = base({
      accounts: [account({ id: 'acc-cop', currency: 'COP' }), account({ id: 'acc-clp', currency: 'CLP' })],
      incomeSources: [income({ amount: 2000 })],
      debts: [
        debt({ creditorName: 'Sin saldo', remainingBalance: null, principalAmount: null }),
        debt({ creditorName: 'En CLP', currency: 'CLP', remainingBalance: 9000 }),
      ],
    });
    const plan = buildDebtPayoffPlan(s);
    const cop = plan.byCurrency.find((c) => c.currency === 'COP')!;
    const clp = plan.byCurrency.find((c) => c.currency === 'CLP')!;
    expect(cop.debts[0]).toMatchObject({ name: 'Sin saldo', status: 'unknown_balance', position: null });
    expect(cop.totalDebt).toBe(0);
    expect(clp.totalDebt).toBe(9000);
    expect(clp.quincenas[0]!.income).toBe(0);
    expect(clp.allPaidDate).toBeNull();
    expect(clp.totalDebtCop).toBeNull(); // sin tasa registrada no se convierte
    expect(plan.toConfirm.some((t) => t.includes('Sin saldo'))).toBe(true);
  });

  it('la prima pendiente de confirmar no cuenta como ingreso', () => {
    const s = base({
      incomeSources: [
        income({
          id: 'p',
          name: 'Prima',
          kind: 'bonus',
          schedule: 'once',
          expectedDate: '2026-10-15',
          status: 'pending_confirmation',
          amount: 5000,
        }),
      ],
      debts: [debt({ remainingBalance: 100 })],
    });
    const cop = buildDebtPayoffPlan(s).byCurrency[0]!;
    expect(cop.quincenas[0]!.income).toBe(0);
  });
});
