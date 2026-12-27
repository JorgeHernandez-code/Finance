import { describe, expect, it } from 'vitest';
import {
  buildDebtPayoffPlan,
  normalizeOrder,
  occurrences,
  planGroupOf,
  quincenaOf,
} from '@/domain/finance/debtPlan';
import { isOpenDebt, isPendingLoan, toDebtView } from '@/domain/finance/debts';
import { isBookkeeping, type SnapshotIncomeSource } from '@/domain/finance/snapshot';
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

describe('cuando no alcanza: qué pagar primero y qué negociar', () => {
  // Cifras ficticias. Hoy 15 oct: entra 1.000 de la quincena.
  const scenario = () =>
    base({
      accounts: [account({ id: 'acc-cop', currency: 'COP', currentBalance: 100 })],
      incomeSources: [income({ amount: 2000 })],
      recurring: [
        recurring({
          id: 'sub',
          name: 'Streaming',
          amount: 50,
          nextBillingDate: '2026-10-15',
          isEssential: false,
        }),
      ],
      debts: [
        debt({
          id: 'credito',
          creditorName: 'Crédito',
          kind: 'bank_loan',
          priority: 'high',
          remainingBalance: 500,
          installmentAmount: 500,
          nextPaymentDate: '2026-10-15',
        }),
        debt({
          id: 'amigo',
          creditorName: 'Amigo',
          kind: 'personal_loan',
          remainingBalance: 200,
          installmentAmount: 200,
          nextPaymentDate: '2026-10-15',
        }),
        debt({
          id: 'familia',
          creditorName: 'Familia',
          kind: 'family',
          remainingBalance: 900,
          installmentAmount: 300,
          nextPaymentDate: '2026-10-15',
        }),
      ],
    });

  it('parte del saldo disponible, respeta el colchón y paga por prioridad', () => {
    const q = buildDebtPayoffPlan(scenario(), { reserve: { COP: 200 } }).byCurrency[0]!.quincenas[0]!;
    expect(q.startingCash).toBe(100);
    expect(q.reserve).toBe(200);
    // 100 + 1.000 − 200 = 900: Crédito 500, Amigo 200, Familia 200 de 300; Streaming nada.
    expect(q.payments.filter((p) => p.type === 'fixed').map((p) => [p.name, p.amount])).toEqual([
      ['Crédito', 500],
      ['Amigo', 200],
      ['Familia', 200],
    ]);
    expect(q.shortfalls.map((x) => [x.name, x.pay, x.short, x.advice])).toEqual([
      ['Familia', 200, 100, 'negotiate'],
      ['Streaming', 0, 50, 'pause'],
    ]);
    expect(q.shortfall).toBe(150);
    expect(q.free).toBe(0);
    expect(q.canSpend).toBe(0);
  });

  it('nunca muestra valores negativos', () => {
    const plan = buildDebtPayoffPlan(scenario(), { reserve: { COP: 5000 } });
    const q = plan.byCurrency[0]!.quincenas[0]!;
    for (const v of [q.free, q.canSpend, q.toDebts, q.shortfall]) expect(v).toBeGreaterThanOrEqual(0);
    expect(q.payments).toEqual([]);
    expect(q.shortfalls.every((x) => x.pay === 0 && x.short > 0)).toBe(true);
    expect(plan.byCurrency[0]!.deficit).toBe(true);
  });

  it('una obligación prioritaria que no alcanza se marca para cubrir, no para negociar', () => {
    const q = buildDebtPayoffPlan(scenario(), { startingCash: { COP: 0 }, reserve: { COP: 700 } })
      .byCurrency[0]!.quincenas[0]!;
    expect(q.shortfalls.find((x) => x.name === 'Crédito')).toMatchObject({
      pay: 300,
      short: 200,
      advice: 'cover',
    });
  });
});

describe('préstamo por recibir', () => {
  // Cifras ficticias. Llega 1.000 el 30 oct; se devuelven 1.200 el 30 nov.
  const loan = () =>
    debt({
      id: 'prestamo',
      creditorName: 'Prestamista',
      kind: 'personal_loan',
      priority: 'high',
      principalAmount: 1200,
      remainingBalance: 1200,
      dueDate: '2026-11-30',
      nextPaymentDate: '2026-11-30',
      installmentAmount: 1200,
      disbursement: { status: 'pending', amount: 1000, expectedDate: '2026-10-30', accountId: null },
    });

  it('no se cuenta como deuda abierta ni en el total hasta que llega', () => {
    const d = loan();
    expect(isOpenDebt(d)).toBe(false);
    expect(isPendingLoan(d)).toBe(true);
    const cop = buildDebtPayoffPlan(base({ debts: [d] }), { share: 0 }).byCurrency[0]!;
    expect(cop.totalDebt).toBe(0);
  });

  it('entra como dinero recibido (no ingreso) en su quincena y se paga desde entonces', () => {
    const s = base({ incomeSources: [income({ amount: 2000 })], debts: [loan()] });
    const cop = buildDebtPayoffPlan(s, { share: 0, show: 4 }).byCurrency[0]!;
    const [q15, q31, q15n, q30n] = cop.quincenas;
    expect(q15!.loanIn).toBe(0);
    expect(q31!.loanIn).toBe(1000);
    expect(q31!.income).toBe(1000); // el préstamo no se suma al ingreso
    expect(q31!.loansIn.map((l) => l.name)).toEqual(['Prestamista']);
    expect(q31!.payments).toEqual([]); // no se paga antes de la fecha pactada
    expect(q15n!.payments).toEqual([]);
    expect(q30n!.payments.map((p) => [p.name, p.amount])).toEqual([['Prestamista', 1000]]);
    expect(q30n!.shortfalls[0]).toMatchObject({ name: 'Prestamista', short: 200, advice: 'cover' });
  });

  it('un préstamo recibido no es ingreso ni actividad', () => {
    expect(isBookkeeping({ isLoanProceeds: true })).toBe(true);
    expect(isBookkeeping({ isAdjustment: true })).toBe(true);
    expect(isBookkeeping({})).toBe(false);
  });
});
