/**
 * Nómina en Colombia (contrato laboral): pagos quincenales o mensuales,
 * descuentos de ley (salud y pensión sobre el salario devengado), auxilio
 * de transporte (no es base de descuentos), meses proporcionales con base
 * comercial de 30 días y prima de servicios.
 *
 * Funciones puras. Todo resultado trae su explicación paso a paso para que
 * el usuario pueda compararlo con lo que realmente recibió: el cálculo es una
 * ESTIMACIÓN y lo que manda es el valor confirmado.
 */
import { addDaysIso, monthEnd, monthStart, type IsoDate } from '@/shared/lib/dates';
import { CO_PAYROLL_DEADLINES, payrollParametersFor } from './payrollParameters';
import type { SnapshotIncomeSource } from './snapshot';

const pad = (n: number) => String(n).padStart(2, '0');
const isoOf = (y: number, m: number, d: number): IsoDate => `${y}-${pad(m)}-${pad(d)}`;
const parts = (iso: IsoDate) => iso.slice(0, 10).split('-').map(Number) as [number, number, number];
/** Pesos enteros (la nómina en COP no maneja centavos). */
const unit = (x: number) => Math.round(x);
const fmt = (x: number) => unit(x).toLocaleString('es-CO');

/**
 * Días entre dos fechas (ambas incluidas) con base comercial 30/360: todos los
 * meses tienen 30 días; el día 31 no se cuenta y el último día de febrero
 * cuenta como 30.
 */
export function commercialDays(from: IsoDate, to: IsoDate): number {
  if (to < from) return 0;
  const [y1, m1, d1] = parts(from);
  const [y2, m2, d2] = parts(to);
  const start = Math.min(d1, 30);
  let end = Math.min(d2, 30);
  if (to === monthEnd(to)) end = 30;
  return (y2 - y1) * 360 + (m2 - m1) * 30 + (end - start) + 1;
}

export interface TransportAllowance {
  /** null = el año no está configurado y no hay valor manual: por confirmar. */
  monthly: number | null;
  source: string | null;
}

export function transportAllowanceFor(income: SnapshotIncomeSource, year: number): TransportAllowance {
  if (!income.transportAllowance) return { monthly: 0, source: null };
  if (income.transportAllowanceOverride !== null)
    return { monthly: income.transportAllowanceOverride, source: 'valor indicado por ti' };
  const params = payrollParametersFor(year);
  return params
    ? { monthly: params.transportAllowance, source: params.source }
    : { monthly: null, source: null };
}

export interface SalaryPayment {
  /** Fecha esperada de pago. */
  date: IsoDate;
  periodStart: IsoDate;
  periodEnd: IsoDate;
  /** Días trabajados del periodo (base comercial). */
  days: number;
  gross: number;
  /** Salud + pensión (se descuentan en el último pago del mes). */
  deductions: number;
  /** Auxilio de transporte (se paga en el último pago del mes). */
  transportAllowance: number;
  net: number;
}

export interface SalaryMonth {
  month: IsoDate;
  payments: SalaryPayment[];
  days: number;
  gross: number;
  deductions: number;
  transportAllowance: number;
  net: number;
  /** El mes no está completo (ingreso o retiro a mitad de mes). */
  proportional: boolean;
  /** Algún componente es desconocido (p. ej. auxilio de un año sin configurar). */
  incomplete: boolean;
  explanation: string[];
}

function payDate(year: number, month: number, day: number): IsoDate {
  const last = parts(monthEnd(isoOf(year, month, 1)))[2];
  return isoOf(year, month, Math.min(day, last));
}

/**
 * Pagos de sueldo de un mes. Quincenal: días 1–15 se pagan el 15 y días 16–30
 * el día de pago (30, o el último día si el mes es más corto); los descuentos
 * y el auxilio se aplican en el segundo pago. Mensual: un solo pago.
 */
export function salaryMonth(income: SnapshotIncomeSource, anyDay: IsoDate): SalaryMonth | null {
  if (income.kind !== 'salary' || income.grossSalary === null) return null;
  const start = monthStart(anyDay);
  const end = monthEnd(anyDay);
  const [year, month] = parts(start);
  const hired = income.employmentStart;
  if (hired && hired > end) return null;

  const secondDay = income.payDay ?? 30;
  const periods: { from: IsoDate; to: IsoDate; date: IsoDate }[] =
    income.schedule === 'semimonthly'
      ? [
          { from: start, to: isoOf(year, month, 15), date: isoOf(year, month, 15) },
          { from: isoOf(year, month, 16), to: end, date: payDate(year, month, secondDay) },
        ]
      : [{ from: start, to: end, date: payDate(year, month, secondDay) }];

  const gross = income.grossSalary;
  const ratePct = income.healthPct + income.pensionPct;
  const allowance = transportAllowanceFor(income, year);
  const explanation: string[] = [];
  const worked = periods
    .map((p) => {
      const from = hired && hired > p.from ? hired : p.from;
      return { ...p, from, days: from > p.to ? 0 : commercialDays(from, p.to) };
    })
    .filter((p) => p.days > 0);
  if (worked.length === 0) return null;

  const totalDays = worked.reduce((acc, p) => acc + p.days, 0);
  const proportional = totalDays < 30;
  const payments: SalaryPayment[] = worked.map((p) => ({
    date: p.date,
    periodStart: p.from,
    periodEnd: p.to,
    days: p.days,
    gross: unit((gross * p.days) / 30),
    deductions: 0,
    transportAllowance: 0,
    net: 0,
  }));
  const monthGross = payments.reduce((acc, p) => acc + p.gross, 0);
  const deductions = unit((monthGross * ratePct) / 100);
  const transport = allowance.monthly === null ? 0 : unit((allowance.monthly * totalDays) / 30);
  const last = payments[payments.length - 1]!;
  last.deductions = deductions;
  last.transportAllowance = transport;
  for (const p of payments) p.net = p.gross - p.deductions + p.transportAllowance;

  explanation.push(
    proportional
      ? `Mes proporcional: ${totalDays} de 30 días (base comercial; el día 31 no se cuenta).`
      : 'Mes completo: 30 días (base comercial).'
  );
  for (const p of payments)
    explanation.push(
      `Pago del ${p.date}: ${p.days} día(s) × ${fmt(gross)} / 30 = ${fmt(p.gross)} devengado.`
    );
  explanation.push(
    `Salud ${income.healthPct}% + pensión ${income.pensionPct}% sobre ${fmt(monthGross)} = −${fmt(deductions)} (en el pago del ${last.date}).`
  );
  if (income.transportAllowance) {
    explanation.push(
      allowance.monthly === null
        ? `Auxilio de transporte ${year}: no configurado. Agrégalo en los parámetros del año o indica el valor (por confirmar).`
        : `Auxilio de transporte ${fmt(allowance.monthly)}${allowance.source ? ` (${allowance.source})` : ''} × ${totalDays} / 30 = +${fmt(transport)}. No es base de descuentos.`
    );
  }
  const net = payments.reduce((acc, p) => acc + p.net, 0);
  explanation.push(`Neto del mes: ${fmt(net)}.`);

  return {
    month: start,
    payments,
    days: totalDays,
    gross: monthGross,
    deductions,
    transportAllowance: transport,
    net,
    proportional,
    incomplete: income.transportAllowance && allowance.monthly === null,
    explanation,
  };
}

export type PrimaApplicability = 'yes' | 'no' | 'unconfirmed';

export interface PrimaEstimate {
  year: number;
  half: 1 | 2;
  /** Fecha límite legal de pago. */
  deadline: IsoDate;
  periodStart: IsoDate;
  periodEnd: IsoDate;
  /** Días trabajados del semestre (base comercial, máx. 180). */
  days: number;
  /** Salario + auxilio de transporte. */
  base: number;
  /** null = no aplica o no se puede calcular. */
  amount: number | null;
  applicability: PrimaApplicability;
  explanation: string[];
}

/** La prima aplica a contratos laborales que no sean de salario integral. */
export function primaApplicability(income: SnapshotIncomeSource): PrimaApplicability {
  if (income.kind !== 'salary') return 'no';
  if (income.integralSalary || income.contractType === 'services') return 'no';
  return income.contractType === 'labor' ? 'yes' : 'unconfirmed';
}

/**
 * Prima de servicios de un semestre: (salario + auxilio de transporte) ×
 * días trabajados / 360. Días con base comercial, como el resto de la nómina.
 */
export function primaEstimate(income: SnapshotIncomeSource, year: number, half: 1 | 2): PrimaEstimate | null {
  if (income.kind !== 'salary' || income.grossSalary === null) return null;
  const semStart = half === 1 ? isoOf(year, 1, 1) : isoOf(year, 7, 1);
  const semEnd = half === 1 ? isoOf(year, 6, 30) : isoOf(year, 12, 31);
  const dl = half === 1 ? CO_PAYROLL_DEADLINES.primaFirstHalf : CO_PAYROLL_DEADLINES.primaSecondHalf;
  const deadline = isoOf(year, dl.month, dl.day);
  const from =
    income.employmentStart && income.employmentStart > semStart ? income.employmentStart : semStart;
  if (from > semEnd) return null;
  const days = Math.min(180, commercialDays(from, semEnd));
  const allowance = transportAllowanceFor(income, year);
  const base = income.grossSalary + (allowance.monthly ?? 0);
  const applicability = primaApplicability(income);
  const amount = applicability === 'no' ? null : unit((base * days) / 360);
  const explanation = [
    `Semestre ${half} de ${year}: del ${from} al ${semEnd} = ${days} día(s) (base comercial).`,
    `Base: salario ${fmt(income.grossSalary)}${income.transportAllowance ? ` + auxilio ${allowance.monthly === null ? '(por confirmar)' : fmt(allowance.monthly)}` : ''} = ${fmt(base)}.`,
    amount === null
      ? 'No aplica: salario integral o contrato que no es laboral.'
      : `Prima estimada: ${fmt(base)} × ${days} / 360 = ${fmt(amount)}. Límite de pago: ${deadline}.`,
  ];
  if (applicability === 'unconfirmed')
    explanation.push('Por confirmar: aplica solo con contrato laboral y salario no integral.');
  return {
    year,
    half,
    deadline,
    periodStart: from,
    periodEnd: semEnd,
    days,
    base,
    amount,
    applicability,
    explanation,
  };
}

export interface PayrollReminder {
  key: string;
  date: IsoDate;
  title: string;
  detail: string;
}

/**
 * Recordatorios de prestaciones (sin montos: dependen del empleador y del
 * fondo). Solo para contratos laborales o por confirmar, no salario integral.
 */
export function payrollReminders(
  income: SnapshotIncomeSource,
  today: IsoDate,
  horizonDays: number
): PayrollReminder[] {
  if (primaApplicability(income) === 'no' || income.status !== 'active') return [];
  const until = addDaysIso(today, horizonDays);
  const inRange = (d: IsoDate) => d >= today && d <= until;
  const hired = income.employmentStart;
  const reminders: PayrollReminder[] = [];
  const [year] = parts(today);

  for (const y of [year, year + 1]) {
    for (const half of [1, 2] as const) {
      const p = primaEstimate(income, y, half);
      if (p && inRange(p.deadline))
        reminders.push({
          key: `prima-${income.id}-${y}-${half}`,
          date: p.deadline,
          title: 'Prima de servicios: fecha límite de pago',
          detail: 'Verifica que tu empleador la pague y confírmala cuando la recibas.',
        });
    }
    // Cesantías e intereses del año anterior (solo si ya trabajabas ese año).
    if (!hired || hired <= isoOf(y - 1, 12, 31)) {
      const interest = isoOf(
        y,
        CO_PAYROLL_DEADLINES.severanceInterest.month,
        CO_PAYROLL_DEADLINES.severanceInterest.day
      );
      const deposit = isoOf(
        y,
        CO_PAYROLL_DEADLINES.severanceDeposit.month,
        CO_PAYROLL_DEADLINES.severanceDeposit.day
      );
      if (inRange(interest))
        reminders.push({
          key: `severance-interest-${income.id}-${y}`,
          date: interest,
          title: 'Intereses sobre cesantías',
          detail:
            'El empleador te los paga directamente a más tardar el 31 de enero (12% anual sobre las cesantías).',
        });
      if (inRange(deposit))
        reminders.push({
          key: `severance-${income.id}-${y}`,
          date: deposit,
          title: 'Consignación de cesantías al fondo',
          detail: 'El empleador debe consignarlas en tu fondo de cesantías a más tardar el 14 de febrero.',
        });
    }
  }
  if (hired) {
    const [hy, hm, hd] = parts(hired);
    for (const y of [year, year + 1]) {
      const years = y - hy;
      if (years < 1) continue;
      const anniversary = payDate(y, hm, hd);
      if (inRange(anniversary))
        reminders.push({
          key: `vacation-${income.id}-${y}`,
          date: anniversary,
          title: 'Vacaciones: cumples un año más de trabajo',
          detail: 'Por cada año trabajado tienes derecho a 15 días hábiles de vacaciones remuneradas.',
        });
    }
  }
  return reminders;
}
