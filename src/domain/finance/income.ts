/**
 * Ingresos esperados: proyección de lo que entrará (sueldo, ingresos
 * mensuales, remesas entre cuentas propias y pagos únicos pendientes de
 * confirmar). Nada de esto es dinero recibido: lo recibido son movimientos.
 */
import { addDaysIso, addMonthsIso, monthEnd, monthStart, type IsoDate } from '@/shared/lib/dates';
import { addToTotals, multiplyMoney, type CurrencyTotals } from '@/shared/lib/money';
import { findRate } from './fx';
import { payrollReminders, primaEstimate, salaryMonth, type PayrollReminder } from './payroll';
import type { FinancialSnapshot, SnapshotIncomeSource } from './snapshot';

export interface IncomeEvent {
  key: string;
  incomeId: string;
  date: IsoDate;
  name: string;
  kind: SnapshotIncomeSource['kind'];
  /** Cuenta de destino. */
  accountId: string | null;
  currency: string;
  /** Monto que entra a la cuenta de destino. null = por confirmar. */
  amount: number | null;
  /** Estimado (prima, remesa con tasa variable, mes proporcional…). */
  estimate: boolean;
  /** Pago único pendiente de que el usuario lo confirme. */
  pendingConfirmation: boolean;
  /** Remesa: lo que sale de la cuenta de origen (incluye la comisión). */
  remittance?: {
    sourceAccountId: string;
    sentAmount: number | null;
    sentCurrency: string;
    fee: number | null;
    rate: number | null;
    rateDate: IsoDate | null;
  };
  detail: string[];
}

const pad = (n: number) => String(n).padStart(2, '0');
function dayIn(month: IsoDate, day: number): IsoDate {
  const last = Number(monthEnd(month).slice(8, 10));
  return `${month.slice(0, 7)}-${pad(Math.min(day, last))}`;
}

const isLive = (i: SnapshotIncomeSource) => i.status === 'active' || i.status === 'pending_confirmation';

function accountCurrency(s: FinancialSnapshot, accountId: string | null): string | null {
  return accountId ? (s.accounts.find((a) => a.id === accountId)?.currency ?? null) : null;
}

/** Eventos de ingreso esperados entre `from` y `to` (ambos incluidos). */
export function expectedIncomeEvents(s: FinancialSnapshot, from: IsoDate, to: IsoDate): IncomeEvent[] {
  const events: IncomeEvent[] = [];
  const months: IsoDate[] = [];
  for (let m = monthStart(from); m <= to; m = addMonthsIso(m, 1)) months.push(m);

  for (const inc of (s.incomeSources ?? []).filter(isLive)) {
    if (inc.schedule === 'once') {
      if (!inc.expectedDate || inc.expectedDate < from || inc.expectedDate > to) continue;
      events.push({
        key: `inc-${inc.id}`,
        incomeId: inc.id,
        date: inc.expectedDate,
        name: inc.name,
        kind: inc.kind,
        accountId: inc.accountId,
        currency: accountCurrency(s, inc.accountId) ?? inc.currency,
        amount: inc.amount,
        estimate: inc.amountIsEstimate || inc.amount === null,
        pendingConfirmation: inc.status === 'pending_confirmation',
        detail: inc.notes ? [inc.notes] : [],
      });
      continue;
    }
    if (inc.status !== 'active') continue;

    for (const month of months) {
      if (inc.kind === 'salary') {
        const sm = salaryMonth(inc, month);
        if (!sm) continue;
        for (const p of sm.payments) {
          if (p.date < from || p.date > to) continue;
          events.push({
            key: `sal-${inc.id}-${p.date}`,
            incomeId: inc.id,
            date: p.date,
            name: inc.name,
            kind: 'salary',
            accountId: inc.accountId,
            currency: inc.currency,
            amount: p.net,
            estimate: sm.proportional || sm.incomplete || inc.amountIsEstimate,
            pendingConfirmation: false,
            detail: sm.explanation,
          });
        }
        continue;
      }

      const dates =
        inc.schedule === 'semimonthly'
          ? [dayIn(month, 15), dayIn(month, inc.payDay ?? 30)]
          : [dayIn(month, inc.payDay ?? 1)];
      const share = inc.amount === null ? null : inc.schedule === 'semimonthly' ? inc.amount / 2 : inc.amount;
      for (const date of dates) {
        if (date < from || date > to) continue;
        if (inc.kind === 'remittance' && inc.sourceAccountId) {
          const destCurrency = accountCurrency(s, inc.accountId) ?? inc.currency;
          const rate = findRate(s.rates, inc.currency, destCurrency, s.today);
          const received = share === null || !rate ? null : multiplyMoney(share, rate.rate);
          events.push({
            key: `rem-${inc.id}-${date}`,
            incomeId: inc.id,
            date,
            name: inc.name,
            kind: 'remittance',
            accountId: inc.accountId,
            currency: destCurrency,
            amount: received,
            estimate: true,
            pendingConfirmation: false,
            remittance: {
              sourceAccountId: inc.sourceAccountId,
              sentAmount: share,
              sentCurrency: inc.currency,
              fee: inc.feeAmount,
              rate: rate?.rate ?? null,
              rateDate: rate?.date ?? null,
            },
            detail: [
              rate
                ? `Tasa ${inc.currency}→${destCurrency} de tu último envío (o la registrada) del ${rate.date}: ${rate.rate}. Se recalcula con lo que realmente recibas en cada remesa.`
                : `Sin tasa ${inc.currency}→${destCurrency} registrada: el monto que llega queda por confirmar.`,
              ...(inc.feeAmount
                ? [`Comisión aprox. ${inc.feeAmount} ${inc.currency} (se registra como gasto aparte).`]
                : []),
            ],
          });
          continue;
        }
        events.push({
          key: `inc-${inc.id}-${date}`,
          incomeId: inc.id,
          date,
          name: inc.name,
          kind: inc.kind,
          accountId: inc.accountId,
          currency: inc.currency,
          amount: share,
          estimate: inc.amountIsEstimate || share === null,
          pendingConfirmation: false,
          detail: inc.notes ? [inc.notes] : [],
        });
      }
    }
  }
  return events.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Efecto neto de los ingresos esperados en cada moneda: suma lo que entra y
 * resta lo que sale de la cuenta de origen en las remesas (con su comisión).
 * Los montos por confirmar no se suman y se cuentan en `unknown`.
 */
export function netIncomeByCurrency(
  events: IncomeEvent[],
  includePending = false
): {
  totals: CurrencyTotals;
  unknown: number;
} {
  const totals: CurrencyTotals = {};
  let unknown = 0;
  for (const e of events) {
    if (e.pendingConfirmation && !includePending) continue;
    if (e.amount === null) unknown++;
    else addToTotals(totals, e.currency, e.amount);
    if (e.remittance) {
      const out = e.remittance.sentAmount;
      if (out === null) continue;
      addToTotals(totals, e.remittance.sentCurrency, -(out + (e.remittance.fee ?? 0)));
    }
  }
  return { totals, unknown };
}

/** Sueldo neto esperado de un mes completo (para mostrar el desglose). */
export function salaryOverview(s: FinancialSnapshot, month: IsoDate) {
  return (s.incomeSources ?? [])
    .filter((i) => i.kind === 'salary' && i.status === 'active')
    .map((i) => ({ income: i, month: salaryMonth(i, month) }));
}

/** Prima del semestre en curso para cada sueldo activo. */
export function currentPrimas(s: FinancialSnapshot) {
  const [y, m] = s.today.split('-').map(Number) as [number, number];
  return (s.incomeSources ?? [])
    .filter((i) => i.kind === 'salary' && i.status === 'active')
    .map((i) => ({ income: i, prima: primaEstimate(i, y, m <= 6 ? 1 : 2) }));
}

/** Recordatorios de ingresos: pagos esperados, remesas, primas y prestaciones. */
export function incomeReminders(
  s: FinancialSnapshot,
  horizonDays: number
): (PayrollReminder & { href: '/income' })[] {
  const until = addDaysIso(s.today, horizonDays);
  const reminders: (PayrollReminder & { href: '/income' })[] = [];
  for (const e of expectedIncomeEvents(s, s.today, until)) {
    reminders.push({
      key: `income-${e.key}`,
      date: e.date,
      title:
        e.kind === 'remittance'
          ? `Enviar remesa: ${e.name}`
          : e.pendingConfirmation
            ? `${e.name} (pendiente de confirmar)`
            : `Ingreso esperado: ${e.name}`,
      detail: e.detail[0] ?? '',
      href: '/income',
    });
  }
  // Prima: si ya hay una entrada "pendiente de confirmar" para esa fecha no se repite.
  const pendingDates = new Set(
    (s.incomeSources ?? []).filter((i) => i.schedule === 'once' && i.expectedDate).map((i) => i.expectedDate)
  );
  for (const inc of (s.incomeSources ?? []).filter((i) => i.kind === 'salary'))
    for (const r of payrollReminders(inc, s.today, horizonDays))
      if (!(r.key.startsWith('prima-') && pendingDates.has(r.date)))
        reminders.push({ ...r, href: '/income' });
  return reminders.sort((a, b) => a.date.localeCompare(b.date));
}
