import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida.');
const money = z.coerce.number().finite().positive('Debe ser mayor a 0.');
const optionalMoney = money.nullable();

export const incomeSourceSchema = z
  .object({
    name: z.string().trim().min(1, 'Escribe un nombre.').max(120),
    kind: z.enum(['salary', 'remittance', 'bonus', 'other']),
    accountId: z.string().uuid().nullable(),
    sourceAccountId: z.string().uuid().nullable(),
    currency: z.string().trim().length(3).toUpperCase(),
    amount: optionalMoney,
    schedule: z.enum(['monthly', 'semimonthly', 'once']),
    payDay: z.coerce.number().int().min(1).max(31).nullable(),
    expectedDate: isoDate.nullable(),
    grossSalary: optionalMoney,
    healthPct: z.coerce.number().min(0).max(100).default(4),
    pensionPct: z.coerce.number().min(0).max(100).default(4),
    transportAllowance: z.boolean().default(false),
    transportAllowanceOverride: z.coerce.number().finite().min(0).nullable().default(null),
    employmentStart: isoDate.nullable(),
    contractType: z.enum(['labor', 'services', 'unknown']).default('unknown'),
    integralSalary: z.boolean().default(false),
    feeAmount: z.coerce.number().finite().min(0).nullable().default(null),
    status: z.enum(['active', 'pending_confirmation', 'received', 'paused', 'cancelled']).default('active'),
    amountIsEstimate: z.boolean().default(false),
    notes: z.string().trim().max(1000).nullable().default(null),
  })
  .superRefine((v, ctx) => {
    if (v.schedule === 'once' && !v.expectedDate)
      ctx.addIssue({ code: 'custom', path: ['expectedDate'], message: 'Indica la fecha esperada.' });
    if (v.schedule !== 'once' && !v.payDay)
      ctx.addIssue({ code: 'custom', path: ['payDay'], message: 'Indica el día de pago.' });
    if (v.kind === 'salary' && !v.grossSalary)
      ctx.addIssue({ code: 'custom', path: ['grossSalary'], message: 'Indica el salario bruto mensual.' });
    if (v.kind === 'remittance' && (!v.sourceAccountId || !v.accountId))
      ctx.addIssue({
        code: 'custom',
        path: ['sourceAccountId'],
        message: 'Indica la cuenta de origen y la de destino.',
      });
    if (v.kind === 'remittance' && v.sourceAccountId && v.sourceAccountId === v.accountId)
      ctx.addIssue({ code: 'custom', path: ['accountId'], message: 'Las cuentas deben ser distintas.' });
  });

export type IncomeSourceDto = z.input<typeof incomeSourceSchema>;

export const incomeReceiptSchema = z.object({
  incomeId: z.string().uuid(),
  amount: money,
  date: isoDate,
  accountId: z.string().uuid().nullable().default(null),
  notes: z.string().trim().max(500).nullable().default(null),
  idempotencyKey: z.string().uuid().nullable().default(null),
});

export type IncomeReceiptDto = z.input<typeof incomeReceiptSchema>;
