/**
 * Plan de pago de deudas por QUINCENA (1–15 y 16–fin de mes), por moneda.
 *
 * Con los ingresos esperados (sueldo neto, remesas) menos los recurrentes
 * (gastos fijos, suscripciones y cuotas enlazadas a deudas) se obtiene lo
 * libre de cada quincena. De lo libre, una parte configurable va a deudas en
 * el orden de prioridad elegido y el resto es lo que se puede gastar sin
 * romper el plan. Monedas distintas NUNCA se suman: cada moneda tiene su plan.
 *
 * Supuestos (todos visibles para el usuario):
 *   · interés desconocido → 0 (se marca "por confirmar");
 *   · deudas con saldo desconocido → no se programan (por confirmar);
 *   · recurrentes sin fecha → su equivalente mensual repartido en dos quincenas;
 *   · el interés mensual se aplica por mitades en cada quincena.
 */
import { addDaysIso, addMonthsIso, monthEnd, monthStart, type IsoDate } from '@/shared/lib/dates';
import { addToTotals, sumMoney, type CurrencyTotals } from '@/shared/lib/money';
import { monthlyEquivalent } from './cashflow';
import { isOpenDebt, monthlyRate, toDebtView, type DebtView } from './debts';
import { findRate } from './fx';
import { expectedIncomeEvents, netIncomeByCurrency } from './income';
import type { BillingCycle, DebtPlanGroup, FinancialSnapshot, SnapshotRecurring } from './snapshot';

export const DEFAULT_PLAN_ORDER: DebtPlanGroup[] = [
  'overdue',
  'essential',
  'interest',
  'demanding',
  'other',
  'family',
];

export const PLAN_GROUP_LABEL: Record<DebtPlanGroup, string> = {
  overdue: 'Vencidas',
  essential: 'Esenciales y servicios',
  interest: 'Con interés',
  demanding: 'Terceros que ya exigen pago',
  other: 'Otras',
  family: 'Familiares y amigos (cuota flexible)',
};

/** Parte de lo libre que va a deudas si el usuario no elige otra. */
export const DEFAULT_DEBT_SHARE = 0.5;
const MAX_QUINCENAS = 240; // 10 años
const ESSENTIAL_KINDS = new Set(['utility', 'tax', 'fine']);

/** Grupo del plan: el elegido por el usuario o el deducido de los datos. */
export function planGroupOf(debt: DebtView): DebtPlanGroup {
  if (debt.planGroup) return debt.planGroup;
  if (debt.timeline === 'overdue') return 'overdue';
  if (ESSENTIAL_KINDS.has(debt.kind)) return 'essential';
  if ((debt.interestRate ?? 0) > 0) return 'interest';
  if (debt.priority === 'high' || debt.status === 'agreement') return 'demanding';
  if (debt.kind === 'family' || debt.kind === 'friend') return 'family';
  return 'other';
}

export function normalizeOrder(order: readonly string[] | null | undefined): DebtPlanGroup[] {
  const valid = (order ?? []).filter((g): g is DebtPlanGroup => g in PLAN_GROUP_LABEL);
  const unique = [...new Set(valid)];
  return [...unique, ...DEFAULT_PLAN_ORDER.filter((g) => !unique.includes(g))];
}

export interface Quincena {
  start: IsoDate;
  end: IsoDate;
  /** Día de referencia (15 o fin de mes). */
  label: IsoDate;
}

export function quincenaOf(date: IsoDate): Quincena {
  const day = Number(date.slice(8, 10));
  const m = monthStart(date);
  return day <= 15
    ? { start: m, end: `${date.slice(0, 7)}-15`, label: `${date.slice(0, 7)}-15` }
    : { start: `${date.slice(0, 7)}-16`, end: monthEnd(date), label: monthEnd(date) };
}

export function nextQuincena(q: Quincena): Quincena {
  return quincenaOf(addDaysIso(q.end, 1));
}

const CYCLE_STEP: Record<BillingCycle, { days?: number; months?: number }> = {
  weekly: { days: 7 },
  biweekly: { days: 14 },
  monthly: { months: 1 },
  bimonthly: { months: 2 },
  quarterly: { months: 3 },
  yearly: { months: 12 },
};

/** Fechas de cobro de un recurrente dentro de [from, to]. */
export function occurrences(
  r: Pick<SnapshotRecurring, 'billingCycle' | 'nextBillingDate'>,
  from: IsoDate,
  to: IsoDate
): IsoDate[] {
  if (!r.billingCycle || !r.nextBillingDate) return [];
  const step = CYCLE_STEP[r.billingCycle];
  const out: IsoDate[] = [];
  let d = r.nextBillingDate;
  let i = 0;
  while (d <= to && i < 1000) {
    if (d >= from) out.push(d);
    i++;
    d = step.days
      ? addDaysIso(r.nextBillingDate, step.days * i)
      : addMonthsIso(r.nextBillingDate, (step.months ?? 1) * i);
  }
  return out;
}

export interface PlanPayment {
  debtId: string;
  name: string;
  amount: number;
  /** fixed = cuota fija (recurrente enlazado o cuota pactada); extra = abono del plan. */
  type: 'fixed' | 'extra';
}

export interface QuincenaPlan extends Quincena {
  income: number;
  recurring: number;
  /** Cuotas fijas de deudas (incluidas las enlazadas a recurrentes). */
  fixedDebt: number;
  /** Ingresos − recurrentes − cuotas fijas. Negativo = no alcanza. */
  free: number;
  /** Abono adicional sugerido a deudas. */
  toDebts: number;
  /** Lo que se puede gastar sin romper el plan. */
  canSpend: number;
  payments: PlanPayment[];
  /** Hay montos estimados en esta quincena. */
  estimated: boolean;
}

export interface DebtPlanLine {
  debtId: string;
  name: string;
  group: DebtPlanGroup;
  /** Posición de pago (1 = primero). null = no programada. */
  position: number | null;
  balance: number | null;
  /** Cuota sugerida por quincena (promedio mientras la deuda está abierta). */
  suggestedPerQuincena: number | null;
  payoffDate: IsoDate | null;
  status: 'scheduled' | 'unknown_balance' | 'beyond_horizon';
  assumptions: string[];
}

export interface CurrencyPlan {
  currency: string;
  monthlyIncome: number;
  monthlyRecurring: number;
  quincenas: QuincenaPlan[];
  debts: DebtPlanLine[];
  totalDebt: number;
  allPaidDate: IsoDate | null;
  /** Lo libre de las próximas quincenas no alcanza para cubrir recurrentes y cuotas. */
  deficit: boolean;
  notes: string[];
  /** Equivalente en COP del total (solo si hay tasa registrada). */
  totalDebtCop: { amount: number; rate: number; rateDate: IsoDate } | null;
}

export interface DebtPayoffPlan {
  today: IsoDate;
  order: DebtPlanGroup[];
  share: number;
  byCurrency: CurrencyPlan[];
  /** Datos estimados o faltantes (para marcarlos "por confirmar"). */
  toConfirm: string[];
  assumptions: string[];
}

interface SimDebt {
  view: DebtView;
  group: DebtPlanGroup;
  balance: number;
  rate: number;
  paid: number;
  quincenasOpen: number;
  payoff: IsoDate | null;
  linkedRecurring: SnapshotRecurring[];
}

export interface PlanOptions {
  order?: readonly string[] | null;
  /** 0–1: parte de lo libre que va a deudas. */
  share?: number;
  /** Quincenas a mostrar en detalle. */
  show?: number;
}

/** Arma el plan de pago de deudas por quincena, separado por moneda. */
export function buildDebtPayoffPlan(s: FinancialSnapshot, options: PlanOptions = {}): DebtPayoffPlan {
  const today = s.today;
  const order = normalizeOrder(options.order ?? s.debtPlanOrder);
  const share = Math.min(1, Math.max(0, options.share ?? DEFAULT_DEBT_SHARE));
  const show = options.show ?? 6;
  const toConfirm: string[] = [];
  const assumptions = [
    `${Math.round(share * 100)}% de lo libre de cada quincena va a deudas; el resto es lo que puedes gastar.`,
    'Ingresos: sueldo neto y remesas esperados (la prima y otros pagos pendientes NO cuentan hasta que los confirmes).',
    'Monedas separadas: no se suman COP y CLP.',
    'El interés mensual se aplica por mitades cada quincena.',
  ];

  const open = s.debts
    .filter((d) => d.direction === 'i_owe' && isOpenDebt(d))
    .map((d) => toDebtView(d, today));
  const active = s.recurring.filter((r) => r.status === 'active');
  const currencies = [
    ...new Set([
      ...open.map((d) => d.currency),
      ...(s.incomeSources ?? []).filter((i) => i.status === 'active').map((i) => i.currency),
    ]),
  ];

  for (const inc of s.incomeSources ?? []) {
    if (inc.status === 'pending_confirmation')
      toConfirm.push(`${inc.name}: pendiente de confirmar (no cuenta en el plan).`);
    if (inc.amountIsEstimate && inc.status === 'active') toConfirm.push(`${inc.name}: monto estimado.`);
    if (inc.kind === 'salary' && inc.contractType === 'unknown')
      toConfirm.push(`${inc.name}: tipo de contrato por confirmar.`);
  }
  for (const r of active.filter((x) => !x.billingCycle))
    toConfirm.push(`${r.name}: frecuencia desconocida (no se incluye en el plan).`);

  const byCurrency = currencies.sort().map((currency): CurrencyPlan => {
    const notes: string[] = [];
    const sims: SimDebt[] = open
      .filter((d) => d.currency === currency)
      .map((view) => {
        const rate = monthlyRate(view);
        return {
          view,
          group: planGroupOf(view),
          balance: view.remainingBalance ?? 0,
          rate: rate ?? 0,
          paid: 0,
          quincenasOpen: 0,
          payoff: null,
          linkedRecurring: active.filter((r) => r.debtId === view.id && r.currency === currency),
        };
      });
    for (const d of sims) {
      if (d.view.remainingBalance === null)
        toConfirm.push(`${d.view.creditorName}: saldo por confirmar (no se programa).`);
      else if (monthlyRate(d.view) === null)
        toConfirm.push(`${d.view.creditorName}: interés por confirmar (se supone 0).`);
      if (d.view.amountIsEstimate) toConfirm.push(`${d.view.creditorName}: monto aproximado.`);
    }
    const rank = (d: SimDebt) => order.indexOf(d.group);
    const schedulable = sims
      .filter((d) => d.view.remainingBalance !== null && d.balance > 0)
      .sort((a, b) => {
        if (rank(a) !== rank(b)) return rank(a) - rank(b);
        if (a.group === 'overdue')
          return (a.view.nextPaymentDate ?? a.view.dueDate ?? '').localeCompare(
            b.view.nextPaymentDate ?? b.view.dueDate ?? ''
          );
        if (a.group === 'interest' && a.rate !== b.rate) return b.rate - a.rate;
        return a.balance - b.balance;
      });

    const recurringInCurrency = active.filter((r) => r.currency === currency && r.billingCycle);
    const plans: QuincenaPlan[] = [];
    let q = quincenaOf(today);
    let first = true;
    let deficitSeen = false;

    for (let i = 0; i < MAX_QUINCENAS; i++) {
      const from = first ? today : q.start;
      first = false;
      const events = expectedIncomeEvents(s, from, q.end);
      const income = netIncomeByCurrency(events).totals[currency] ?? 0;
      let estimated = events.some(
        (e) => e.estimate && (e.currency === currency || e.remittance?.sentCurrency === currency)
      );

      const payments: PlanPayment[] = [];
      let recurring = 0;
      let fixedDebt = 0;

      for (const r of recurringInCurrency) {
        const linked = r.debtId ? schedulable.find((d) => d.view.id === r.debtId) : undefined;
        if (r.debtId && !linked) {
          // Enlazado a una deuda ya pagada o fuera del plan: deja de cobrarse al terminar la deuda.
          if (!open.some((d) => d.id === r.debtId)) continue;
        }
        const dates = occurrences(r, from, q.end);
        let amount = sumMoney(dates.map(() => r.amount));
        if (!r.nextBillingDate) {
          amount = Math.round(((monthlyEquivalent(r) ?? 0) / 2) * 100) / 100;
          estimated = true;
        }
        if (r.amountIsEstimate) estimated = true;
        if (amount <= 0) continue;
        if (linked) {
          if (linked.balance <= 0) continue;
          const pay = Math.min(amount, linked.balance);
          linked.balance = Math.round((linked.balance - pay) * 100) / 100;
          linked.paid += pay;
          fixedDebt += pay;
          payments.push({
            debtId: linked.view.id,
            name: linked.view.creditorName,
            amount: pay,
            type: 'fixed',
          });
        } else {
          recurring += amount;
        }
      }

      // Cuotas pactadas de deudas SIN recurrente enlazado.
      for (const d of schedulable) {
        if (d.balance <= 0 || d.linkedRecurring.length > 0 || !d.view.installmentAmount) continue;
        const dates = d.view.nextPaymentDate
          ? occurrences({ billingCycle: 'monthly', nextBillingDate: d.view.nextPaymentDate }, from, q.end)
          : [];
        let due = sumMoney(dates.map(() => d.view.installmentAmount!));
        if (!d.view.nextPaymentDate) due = d.view.installmentAmount / 2;
        if (due <= 0) continue;
        const pay = Math.min(due, d.balance);
        d.balance = Math.round((d.balance - pay) * 100) / 100;
        d.paid += pay;
        fixedDebt += pay;
        payments.push({ debtId: d.view.id, name: d.view.creditorName, amount: pay, type: 'fixed' });
      }

      const free = Math.round((income - recurring - fixedDebt) * 100) / 100;
      if (free < 0) deficitSeen = deficitSeen || i < show;
      let pool = free > 0 ? Math.round(free * share * 100) / 100 : 0;
      const toDebtsStart = pool;
      for (const d of schedulable) {
        if (pool <= 0) break;
        if (d.balance <= 0) continue;
        const pay = Math.min(pool, d.balance);
        d.balance = Math.round((d.balance - pay) * 100) / 100;
        d.paid += pay;
        pool = Math.round((pool - pay) * 100) / 100;
        payments.push({ debtId: d.view.id, name: d.view.creditorName, amount: pay, type: 'extra' });
      }
      const toDebts = Math.round((toDebtsStart - pool) * 100) / 100;

      // Interés del periodo (mitad del mensual) y cierre de deudas pagadas.
      for (const d of schedulable) {
        if (d.balance > 0) {
          d.quincenasOpen++;
          if (d.rate > 0) d.balance = Math.round(d.balance * (1 + d.rate / 2) * 100) / 100;
        } else if (!d.payoff) {
          d.payoff = q.label;
          d.quincenasOpen++;
        }
      }

      plans.push({
        ...q,
        start: from,
        income,
        recurring: Math.round(recurring * 100) / 100,
        fixedDebt: Math.round(fixedDebt * 100) / 100,
        free,
        toDebts,
        canSpend: Math.max(0, Math.round((free - toDebts) * 100) / 100),
        payments,
        estimated,
      });
      if (i >= show - 1 && schedulable.every((d) => d.balance <= 0)) break;
      q = nextQuincena(q);
    }

    const debts: DebtPlanLine[] = [
      ...schedulable.map((d, idx): DebtPlanLine => ({
        debtId: d.view.id,
        name: d.view.creditorName,
        group: d.group,
        position: idx + 1,
        balance: d.view.remainingBalance,
        suggestedPerQuincena: d.quincenasOpen > 0 ? Math.round((d.paid / d.quincenasOpen) * 100) / 100 : null,
        payoffDate: d.payoff,
        status: d.payoff ? 'scheduled' : 'beyond_horizon',
        assumptions: [
          ...(monthlyRate(d.view) === null ? ['Interés por confirmar: se supone 0.'] : []),
          ...(d.linkedRecurring.length
            ? ['Cuota fija enlazada a un recurrente (se cuenta una sola vez).']
            : []),
          ...(d.group === 'family' ? ['Cuota flexible: recibe lo que queda después de las demás.'] : []),
        ],
      })),
      ...sims
        .filter((d) => d.view.remainingBalance === null)
        .map((d): DebtPlanLine => ({
          debtId: d.view.id,
          name: d.view.creditorName,
          group: d.group,
          position: null,
          balance: null,
          suggestedPerQuincena: null,
          payoffDate: null,
          status: 'unknown_balance',
          assumptions: ['Saldo por confirmar: no se programa ni se suma.'],
        })),
    ];

    const totalDebt = sumMoney(schedulable.map((d) => d.view.remainingBalance ?? 0));
    const scheduled = debts.filter((d) => d.status === 'scheduled');
    const allPaidDate =
      schedulable.length > 0 && scheduled.length === schedulable.length
        ? scheduled
            .map((d) => d.payoffDate!)
            .sort()
            .at(-1)!
        : null;
    if (schedulable.length > 0 && !allPaidDate)
      notes.push(
        'Con el flujo actual no se terminan de pagar todas las deudas en 10 años: revisa ingresos, gastos o el porcentaje para deudas.'
      );
    if (deficitSeen)
      notes.push(
        'En alguna de las próximas quincenas los recurrentes y cuotas superan los ingresos esperados.'
      );

    const monthTotals: CurrencyTotals = {};
    const nextMonth = addMonthsIso(monthStart(today), 1);
    const monthEvents = expectedIncomeEvents(s, nextMonth, monthEnd(nextMonth));
    addToTotals(monthTotals, currency, netIncomeByCurrency(monthEvents).totals[currency] ?? 0);
    const monthlyRecurring = sumMoney(
      recurringInCurrency.filter((r) => !r.debtId).map((r) => monthlyEquivalent(r) ?? 0)
    );
    const rate = currency === 'COP' ? null : findRate(s.rates, currency, 'COP', today);

    return {
      currency,
      monthlyIncome: monthTotals[currency] ?? 0,
      monthlyRecurring,
      quincenas: plans.slice(0, show),
      debts,
      totalDebt,
      allPaidDate,
      deficit: deficitSeen,
      notes,
      totalDebtCop: rate
        ? { amount: Math.round(totalDebt * rate.rate), rate: rate.rate, rateDate: rate.date }
        : null,
    };
  });

  return { today, order, share, byCurrency, toConfirm: [...new Set(toConfirm)], assumptions };
}
