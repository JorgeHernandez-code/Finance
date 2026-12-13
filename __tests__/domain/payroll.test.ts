import { describe, expect, it } from 'vitest';
import {
  commercialDays,
  payrollReminders,
  primaApplicability,
  primaEstimate,
  salaryMonth,
  transportAllowanceFor,
} from '@/domain/finance/payroll';
import type { SnapshotIncomeSource } from '@/domain/finance/snapshot';

// Salario ficticio. El auxilio de transporte 2026 (249.095) es el valor legal
// (Decreto 1470 de 2025) configurado en payrollParameters.
const ALLOWANCE_2026 = 249_095;

function salary(p: Partial<SnapshotIncomeSource> = {}): SnapshotIncomeSource {
  return {
    id: 'sal-1',
    name: 'Sueldo',
    kind: 'salary',
    accountId: 'acc-cop',
    sourceAccountId: null,
    currency: 'COP',
    amount: null,
    schedule: 'semimonthly',
    payDay: 30,
    expectedDate: null,
    grossSalary: 2_000_000,
    healthPct: 4,
    pensionPct: 4,
    transportAllowance: true,
    transportAllowanceOverride: null,
    employmentStart: null,
    contractType: 'labor',
    integralSalary: false,
    feeAmount: null,
    status: 'active',
    amountIsEstimate: false,
    receivedAt: null,
    notes: null,
    ...p,
  };
}

describe('commercialDays (base 30/360)', () => {
  it('cuenta todo mes completo como 30 días, aunque tenga 31 o 28', () => {
    expect(commercialDays('2026-10-01', '2026-10-31')).toBe(30);
    expect(commercialDays('2027-02-01', '2027-02-28')).toBe(30);
    expect(commercialDays('2026-01-01', '2026-12-31')).toBe(360);
  });

  it('ingreso a mitad de mes: del 9 al 31 son 22 días', () => {
    expect(commercialDays('2026-12-09', '2026-12-31')).toBe(22);
    expect(commercialDays('2026-12-09', '2026-12-15')).toBe(7);
  });

  it('rango invertido da 0', () => {
    expect(commercialDays('2026-12-10', '2026-12-01')).toBe(0);
  });
});

describe('transportAllowanceFor', () => {
  it('usa el parámetro legal del año', () => {
    expect(transportAllowanceFor(salary(), 2026).monthly).toBe(ALLOWANCE_2026);
  });
  it('un valor manual tiene prioridad', () => {
    expect(transportAllowanceFor(salary({ transportAllowanceOverride: 100_000 }), 2026).monthly).toBe(
      100_000
    );
  });
  it('sin derecho a auxilio es 0; año sin configurar es null (por confirmar)', () => {
    expect(transportAllowanceFor(salary({ transportAllowance: false }), 2026).monthly).toBe(0);
    expect(transportAllowanceFor(salary(), 2099).monthly).toBeNull();
  });
});

describe('salaryMonth: neto quincenal', () => {
  it('mes completo: el 15 paga medio sueldo sin descuentos; el 30 descuenta 8% y suma el auxilio', () => {
    const m = salaryMonth(salary(), '2026-11-10')!;
    expect(m.proportional).toBe(false);
    expect(m.payments).toHaveLength(2);
    const [first, second] = m.payments;
    expect(first).toMatchObject({
      date: '2026-11-15',
      days: 15,
      gross: 1_000_000,
      deductions: 0,
      net: 1_000_000,
    });
    expect(second).toMatchObject({
      date: '2026-11-30',
      days: 15,
      gross: 1_000_000,
      deductions: 160_000,
      transportAllowance: ALLOWANCE_2026,
      net: 1_000_000 - 160_000 + ALLOWANCE_2026,
    });
    expect(m.net).toBe(2_000_000 - 160_000 + ALLOWANCE_2026);
  });

  it('el auxilio no es base de los descuentos', () => {
    const m = salaryMonth(salary(), '2026-11-01')!;
    expect(m.deductions).toBe((2_000_000 * 8) / 100);
  });

  it('meses de 31 días siguen siendo 30 días y pagan el 30', () => {
    const m = salaryMonth(salary(), '2026-10-05')!;
    expect(m.days).toBe(30);
    expect(m.payments[1]!.date).toBe('2026-10-30');
  });

  it('febrero paga el último día del mes y marca incompleto si el año no tiene auxilio configurado', () => {
    const m = salaryMonth(salary(), '2099-02-10')!;
    expect(m.payments[1]!.date).toBe('2099-02-28');
    expect(m.days).toBe(30);
    expect(m.incomplete).toBe(true);
    expect(m.transportAllowance).toBe(0);
  });

  it('salario mensual: un solo pago con todo', () => {
    const m = salaryMonth(salary({ schedule: 'monthly' }), '2026-11-01')!;
    expect(m.payments).toHaveLength(1);
    expect(m.payments[0]!.net).toBe(2_000_000 - 160_000 + ALLOWANCE_2026);
  });
});

describe('salaryMonth: mes de ingreso proporcional', () => {
  const hired = salary({ employmentStart: '2026-12-09' });

  it('ingreso el 9: 7 días en la primera quincena y 15 en la segunda (22 en total)', () => {
    const m = salaryMonth(hired, '2026-12-20')!;
    expect(m.proportional).toBe(true);
    expect(m.days).toBe(22);
    const [first, second] = m.payments;
    expect(first).toMatchObject({ date: '2026-12-15', periodStart: '2026-12-09', days: 7 });
    expect(first!.gross).toBe(Math.round((2_000_000 * 7) / 30));
    expect(first!.net).toBe(first!.gross);
    expect(second!.days).toBe(15);
    expect(second!.gross).toBe(1_000_000);

    const monthGross = first!.gross + second!.gross;
    expect(m.deductions).toBe(Math.round(monthGross * 0.08));
    expect(m.transportAllowance).toBe(Math.round((ALLOWANCE_2026 * 22) / 30));
    expect(m.net).toBe(monthGross - m.deductions + m.transportAllowance);
    expect(m.explanation.join(' ')).toContain('22 de 30 días');
  });

  it('meses anteriores al ingreso no tienen sueldo', () => {
    expect(salaryMonth(hired, '2026-11-15')).toBeNull();
  });

  it('ingreso después del 15: solo hay pago del 30', () => {
    const m = salaryMonth(salary({ employmentStart: '2026-11-20' }), '2026-11-01')!;
    expect(m.payments).toHaveLength(1);
    expect(m.payments[0]!.days).toBe(11);
  });
});

describe('prima de servicios', () => {
  it('proporcional: (salario + auxilio) × días / 360', () => {
    const p = primaEstimate(salary({ employmentStart: '2026-12-09' }), 2026, 2)!;
    expect(p.days).toBe(22);
    expect(p.base).toBe(2_000_000 + ALLOWANCE_2026);
    expect(p.amount).toBe(Math.round(((2_000_000 + ALLOWANCE_2026) * 22) / 360));
    expect(p.deadline).toBe('2026-12-20');
  });

  it('semestre completo: medio mes de salario + auxilio', () => {
    const p = primaEstimate(salary(), 2026, 1)!;
    expect(p.days).toBe(180);
    expect(p.amount).toBe(Math.round((2_000_000 + ALLOWANCE_2026) / 2));
    expect(p.deadline).toBe('2026-06-30');
  });

  it('no hay prima de un semestre anterior al ingreso', () => {
    expect(primaEstimate(salary({ employmentStart: '2026-12-09' }), 2026, 1)).toBeNull();
  });

  it('aplica solo a contrato laboral sin salario integral', () => {
    expect(primaApplicability(salary())).toBe('yes');
    expect(primaApplicability(salary({ contractType: 'unknown' }))).toBe('unconfirmed');
    expect(primaApplicability(salary({ contractType: 'services' }))).toBe('no');
    expect(primaApplicability(salary({ integralSalary: true }))).toBe('no');
    expect(primaEstimate(salary({ integralSalary: true }), 2026, 2)!.amount).toBeNull();
  });
});

describe('payrollReminders', () => {
  it('recuerda la prima y, si ya trabajaba el año anterior, cesantías e intereses (sin montos)', () => {
    const r = payrollReminders(salary({ employmentStart: '2025-03-01' }), '2026-12-13', 70);
    const titles = r.map((x) => x.title).join(' | ');
    expect(r.some((x) => x.date === '2026-12-20')).toBe(true);
    expect(titles).toMatch(/Intereses sobre cesantías/);
    expect(r.every((x) => !/\d{3}\.\d{3}/.test(x.detail))).toBe(true);
  });

  it('quien entró este año no recibe recordatorio de cesantías de un año que no trabajó', () => {
    const r = payrollReminders(salary({ employmentStart: '2026-01-05' }), '2026-01-10', 60);
    expect(r.some((x) => x.key.startsWith('severance'))).toBe(false);
  });

  it('quien entró en diciembre sí recibe los de ese año en enero y febrero siguientes', () => {
    const r = payrollReminders(salary({ employmentStart: '2026-12-09' }), '2026-12-13', 70);
    expect(r.map((x) => x.date)).toEqual(expect.arrayContaining(['2027-01-31', '2027-02-14']));
  });

  it('salario integral no genera recordatorios', () => {
    expect(payrollReminders(salary({ integralSalary: true }), '2026-12-13', 70)).toEqual([]);
  });
});
