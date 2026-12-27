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
 *   · el interés mensual se aplica por mitades en cada quincena;
 *   · la primera quincena parte del dinero disponible real (saldos ≥ 0);
 *   · un préstamo por recibir entra como dinero recibido (NO ingreso) en la
 *     quincena de su fecha esperada, y su deuda se programa desde entonces;
 *   · si no alcanza, se paga en orden de prioridad (dejando el colchón para
 *     vivir) y lo que falta se lista como "negociar / aplazar". Ningún valor
 *     mostrado es negativo: el faltante se informa aparte.
 */
import { addDaysIso, addMonthsIso, monthEnd, monthStart, type IsoDate } from '@/shared/lib/dates';
import { addToTotals, sumMoney, type CurrencyTotals } from '@/shared/lib/money';
import { monthlyEquivalent } from './cashflow';
import { isOpenDebt, isPendingLoan, monthlyRate, toDebtView, type DebtView } from './debts';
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
  /** Fecha de cobro dentro de la quincena (si se conoce). */
  date?: IsoDate | null;
}

/**
 * Lo que no alcanza a pagarse en la quincena.
 *   · negotiate: deuda flexible (familia, amigos, otras): abonar y pedir plazo.
 *   · cover: obligación prioritaria (vencida, servicio, con interés, tercero que
 *     exige): buscar cómo cubrirla antes de la fecha.
 *   · pause: gasto recurrente no esencial: pausarlo o aplazarlo.
 */
export interface PlanShortfall {
  name: string;
  debtId: string | null;
  recurringId: string | null;
  date: IsoDate | null;
  due: number;
  /** Lo que sí alcanza a pagarse. */
  pay: number;
  /** Lo que falta (due − pay). */
  short: number;
  advice: 'negotiate' | 'cover' | 'pause';
}

export interface QuincenaPlan extends Quincena {
  /** Dinero disponible al empezar (solo la primera quincena; las demás, 0). */
  startingCash: number;
  income: number;
  /** Préstamos que se espera recibir en la quincena (no son ingreso). */
  loanIn: number;
  loansIn: { debtId: string; name: string; amount: number; date: IsoDate }[];
  /** Colchón para vivir (comida, arriendo, servicios) que no se toca. */
  reserve: number;
  /** Recurrentes programados (no enlazados a deudas). */
  recurring: number;
  /** Cuotas fijas de deudas programadas (incluidas las enlazadas a recurrentes). */
  fixedDebt: number;
  /** Lo que queda después de pagar lo que alcanza. Nunca negativo. */
  free: number;
  /** Total que no alcanza a pagarse (ver shortfalls). 0 = todo cubierto. */
  shortfall: number;
  shortfalls: PlanShortfall[];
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
  /** Colchón por quincena y moneda usado en el cálculo. */
  reserve: Partial<Record<string, number>>;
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
  /** Préstamo por recibir: fecha esperada de llegada. null = ya es deuda vigente. */
  activeFrom: IsoDate | null;
  /** Monto que se espera recibir (solo préstamos por recibir). */
  disbursement: number;
}

export interface PlanOptions {
  order?: readonly string[] | null;
  /** 0–1: parte de lo libre que va a deudas. */
  share?: number;
  /** Quincenas a mostrar en detalle. */
  show?: number;
  /** Dinero disponible hoy por moneda. Por defecto, la suma de saldos ≥ 0 de las cuentas. */
  startingCash?: Partial<Record<string, number>>;
  /** Colchón por quincena y moneda para vivir (no se usa para pagar). Por defecto 0. */
  reserve?: Partial<Record<string, number>>;
}

interface Due {
  name: string;
  amount: number;
  date: IsoDate | null;
  /** Menor = se paga antes. */
  rank: number;
  debt: SimDebt | null;
  recurringId: string | null;
  essential: boolean;
}

const round2 = (x: number) => Math.round(x * 100) / 100;
const FLEXIBLE_GROUPS = new Set<DebtPlanGroup>(['family', 'other']);

/** Arma el plan de pago de deudas por quincena, separado por moneda. */
export function buildDebtPayoffPlan(s: FinancialSnapshot, options: PlanOptions = {}): DebtPayoffPlan {
  const today = s.today;
  const order = normalizeOrder(options.order ?? s.debtPlanOrder);
  const share = Math.min(1, Math.max(0, options.share ?? DEFAULT_DEBT_SHARE));
  const show = options.show ?? 6;
  const cashFor = (currency: string) =>
    options.startingCash?.[currency] ??
    sumMoney(s.accounts.filter((a) => a.currency === currency).map((a) => Math.max(a.currentBalance, 0)));
  const reserveFor = (currency: string) => Math.max(0, options.reserve?.[currency] ?? 0);
  const toConfirm: string[] = [];
  const assumptions = [
    `${Math.round(share * 100)}% de lo libre de cada quincena va a deudas; el resto es lo que puedes gastar.`,
    'Ingresos: sueldo neto y remesas esperados (la prima y otros pagos pendientes NO cuentan hasta que los confirmes).',
    'Monedas separadas: no se suman COP y CLP.',
    'El interés mensual se aplica por mitades cada quincena.',
    'La primera quincena parte de tu dinero disponible real (saldos en positivo). Lo que sobra de una quincena no se pasa a la siguiente (se supone gastado).',
    'Si no alcanza: primero esenciales, luego cuotas en el orden de prioridad, al final suscripciones no esenciales. Lo que falta se marca para negociar, cubrir o pausar.',
  ];

  const open = s.debts
    .filter((d) => d.direction === 'i_owe' && isOpenDebt(d))
    .map((d) => toDebtView(d, today));
  // Préstamos por recibir con fecha esperada: el plan supone que llegan ese día.
  const pendingLoans = s.debts
    .filter((d) => d.direction === 'i_owe' && isPendingLoan(d))
    .map((d) => toDebtView(d, today));
  for (const d of pendingLoans) {
    const exp = d.disbursement?.expectedDate;
    toConfirm.push(
      exp
        ? `${d.creditorName}: préstamo por recibir el ${exp}. El plan supone que llega; no suma a lo que debes hasta que lo registres.`
        : `${d.creditorName}: préstamo por recibir sin fecha (no se incluye en el plan).`
    );
  }
  const planDebts = [...open, ...pendingLoans.filter((d) => d.disbursement?.expectedDate)];
  const active = s.recurring.filter((r) => r.status === 'active');
  const currencies = [
    ...new Set([
      ...planDebts.map((d) => d.currency),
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
    const sims: SimDebt[] = planDebts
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
          activeFrom: isPendingLoan(view) ? (view.disbursement?.expectedDate ?? null) : null,
          disbursement: isPendingLoan(view) ? (view.disbursement?.amount ?? 0) : 0,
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
      const dues: Due[] = [];
      // Un préstamo por recibir solo se paga desde la quincena en que llega.
      const isActive = (d: SimDebt) => !d.activeFrom || d.activeFrom <= q.end;
      const loansIn = schedulable
        .filter((d) => d.activeFrom && d.activeFrom >= from && d.activeFrom <= q.end)
        .map((d) => ({
          debtId: d.view.id,
          name: d.view.creditorName,
          amount: d.disbursement,
          date: d.activeFrom!,
        }));
      const loanIn = sumMoney(loansIn.map((l) => l.amount));
      if (loansIn.length) estimated = true;

      for (const r of recurringInCurrency) {
        const linked = r.debtId ? schedulable.find((d) => d.view.id === r.debtId) : undefined;
        if (r.debtId && !linked) {
          // Enlazado a una deuda ya pagada o fuera del plan: deja de cobrarse al terminar la deuda.
          if (!planDebts.some((d) => d.id === r.debtId)) continue;
        }
        if (linked && !isActive(linked)) continue;
        const dates = occurrences(r, from, q.end);
        let amount = sumMoney(dates.map(() => r.amount));
        if (!r.nextBillingDate) {
          amount = round2((monthlyEquivalent(r) ?? 0) / 2);
          estimated = true;
        }
        if (r.amountIsEstimate) estimated = true;
        if (amount <= 0) continue;
        dues.push({
          name: linked ? linked.view.creditorName : r.name,
          amount,
          date: dates[0] ?? null,
          rank: linked ? rank(linked) : r.isEssential ? -1 : order.length + 1,
          debt: linked ?? null,
          recurringId: r.id,
          essential: r.isEssential,
        });
      }

      // Cuotas pactadas de deudas SIN recurrente enlazado.
      for (const d of schedulable) {
        if (d.balance <= 0 || d.linkedRecurring.length > 0 || !d.view.installmentAmount || !isActive(d))
          continue;
        const dates = d.view.nextPaymentDate
          ? occurrences({ billingCycle: 'monthly', nextBillingDate: d.view.nextPaymentDate }, from, q.end)
          : [];
        let due = sumMoney(dates.map(() => d.view.installmentAmount!));
        if (!d.view.nextPaymentDate) due = d.view.installmentAmount / 2;
        if (due <= 0) continue;
        dues.push({
          name: d.view.creditorName,
          amount: due,
          date: dates[0] ?? null,
          rank: rank(d),
          debt: d,
          recurringId: null,
          essential: false,
        });
      }

      dues.sort((x, y) => x.rank - y.rank || (x.date ?? '9999').localeCompare(y.date ?? '9999'));

      const startingCash = i === 0 ? cashFor(currency) : 0;
      const reserve = reserveFor(currency);
      let cash = round2(startingCash + income + loanIn - reserve);
      let recurring = 0;
      let fixedDebt = 0;
      const shortfalls: PlanShortfall[] = [];

      for (const due of dues) {
        // Una cuota nunca supera lo que falta de la deuda.
        const amount = due.debt ? Math.min(due.amount, due.debt.balance) : due.amount;
        if (amount <= 0) continue;
        if (due.debt) fixedDebt += amount;
        else recurring += amount;
        const pay = round2(Math.max(0, Math.min(amount, cash)));
        cash = round2(cash - pay);
        if (due.debt && pay > 0) {
          due.debt.balance = round2(due.debt.balance - pay);
          due.debt.paid += pay;
          payments.push({
            debtId: due.debt.view.id,
            name: due.name,
            amount: pay,
            type: 'fixed',
            date: due.date,
          });
        }
        if (pay < amount) {
          const advice: PlanShortfall['advice'] = due.debt
            ? FLEXIBLE_GROUPS.has(due.debt.group) || due.debt.view.negotiable === 'yes'
              ? 'negotiate'
              : 'cover'
            : due.essential
              ? 'cover'
              : 'pause';
          shortfalls.push({
            name: due.name,
            debtId: due.debt?.view.id ?? null,
            recurringId: due.debt ? null : due.recurringId,
            date: due.date,
            due: round2(amount),
            pay,
            short: round2(amount - pay),
            advice,
          });
        }
      }

      const shortfall = sumMoney(shortfalls.map((x) => x.short));
      if (shortfall > 0) deficitSeen = deficitSeen || i < show;
      const free = Math.max(0, cash);
      let pool = free > 0 ? round2(free * share) : 0;
      const toDebtsStart = pool;
      for (const d of schedulable) {
        if (pool <= 0) break;
        if (d.balance <= 0 || !isActive(d)) continue;
        const pay = Math.min(pool, d.balance);
        d.balance = round2(d.balance - pay);
        d.paid += pay;
        pool = round2(pool - pay);
        payments.push({ debtId: d.view.id, name: d.view.creditorName, amount: pay, type: 'extra' });
      }
      const toDebts = round2(toDebtsStart - pool);

      // Interés del periodo (mitad del mensual) y cierre de deudas pagadas.
      for (const d of schedulable) {
        if (!isActive(d)) continue;
        if (d.balance > 0) {
          d.quincenasOpen++;
          if (d.rate > 0) d.balance = round2(d.balance * (1 + d.rate / 2));
        } else if (!d.payoff) {
          d.payoff = q.label;
          d.quincenasOpen++;
        }
      }

      plans.push({
        ...q,
        start: from,
        startingCash,
        income,
        loanIn,
        loansIn,
        reserve,
        recurring: round2(recurring),
        fixedDebt: round2(fixedDebt),
        free,
        shortfall,
        shortfalls,
        toDebts,
        canSpend: Math.max(0, round2(free - toDebts)),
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
          ...(d.activeFrom
            ? [`Préstamo por recibir el ${d.activeFrom}: no suma a lo que debes hasta que lo registres.`]
            : []),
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

    // Los préstamos por recibir no suman a lo que debes hasta que llegan.
    const totalDebt = sumMoney(
      schedulable.filter((d) => !d.activeFrom).map((d) => d.view.remainingBalance ?? 0)
    );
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
        'En alguna de las próximas quincenas no alcanza para todo lo programado: mira "Negociar o aplazar" en esa quincena.'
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

  return {
    today,
    order,
    share,
    reserve: { ...(options.reserve ?? {}) },
    byCurrency,
    toConfirm: [...new Set(toConfirm)],
    assumptions,
  };
}
