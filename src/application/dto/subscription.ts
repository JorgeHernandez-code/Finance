import { z } from 'zod';
import { ICON_NAMES } from '@/shared/config/iconMap';

export const NO_CATEGORY = 'none';
export const NO_ACCOUNT = 'none';
export const NO_CYCLE = 'none';

const optionalId = (none: string) =>
  z
    .string()
    .nullable()
    .optional()
    .transform((value) => (!value || value === none ? null : value));

/** Transporte por semana: días en bus vs. otro medio (bici), con tope opcional por ciclo. */
export const commuteSchema = z
  .object({
    workDaysPerWeek: z.coerce.number().int().min(1, 'Mínimo 1 día').max(7, 'Máximo 7 días'),
    busDaysPerWeek: z.coerce.number().int().min(0, 'No puede ser negativo').max(7, 'Máximo 7 días'),
    busDayCost: z.coerce.number().min(0, 'No puede ser negativo'),
    altDayCost: z.coerce.number().min(0, 'No puede ser negativo'),
    cap: z.coerce.number().positive('El tope debe ser mayor a 0').nullable(),
  })
  .refine((c) => c.busDaysPerWeek <= c.workDaysPerWeek, {
    message: 'Los días en bus no pueden superar los días de trabajo',
    path: ['busDaysPerWeek'],
  });
export type CommuteInputDto = z.infer<typeof commuteSchema>;

const baseSubscriptionSchema = z.object({
  name: z.string().trim().min(1, 'Escribe un nombre').max(80, 'Máximo 80 caracteres'),
  kind: z.enum([
    'subscription',
    'rent',
    'utilities',
    'food',
    'transport',
    'phone',
    'internet',
    'loan_installment',
    'personal',
    'business',
    'extraordinary',
    'other',
  ]),
  isEssential: z.boolean(),
  debtId: optionalId('__none'),
  categoryId: optionalId(NO_CATEGORY),
  accountId: optionalId(NO_ACCOUNT),
  amount: z.coerce.number().positive('El monto debe ser mayor a 0'),
  currency: z.string().length(3),
  // NO_CYCLE (o null) = frecuencia desconocida; fecha vacía = día de cobro desconocido. No se inventan.
  billingCycle: z
    .enum(['weekly', 'biweekly', 'monthly', 'bimonthly', 'quarterly', 'yearly', NO_CYCLE])
    .nullable()
    .transform((value) => (!value || value === NO_CYCLE ? null : value)),
  nextBillingDate: z
    .string()
    .nullable()
    .optional()
    .transform((value) => (value ? value : null))
    .refine((value) => value === null || /^\d{4}-\d{2}-\d{2}$/.test(value), 'Fecha inválida'),
  amountIsEstimate: z.boolean(),
  cycleConfirmed: z.boolean(),
  notes: z
    .string()
    .trim()
    .max(1000)
    .nullable()
    .optional()
    .transform((value) => (value ? value : null)),
  commute: commuteSchema.nullable().optional(),
  icon: z.enum(ICON_NAMES as [string, ...string[]]),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color inválido'),
});

const commuteNeedsCycle = <T extends { commute?: unknown; billingCycle: unknown }>(v: T) =>
  !v.commute || v.billingCycle !== null;
const COMMUTE_CYCLE_ERROR = {
  message: 'Elige cada cuánto apartas el transporte',
  path: ['billingCycle'],
};

export const subscriptionInputSchema = baseSubscriptionSchema.refine(commuteNeedsCycle, COMMUTE_CYCLE_ERROR);
export type SubscriptionInputDto = z.infer<typeof subscriptionInputSchema>;

export const updateSubscriptionSchema = baseSubscriptionSchema
  .extend({ id: z.string().uuid() })
  .refine(commuteNeedsCycle, COMMUTE_CYCLE_ERROR);
export type UpdateSubscriptionInput = z.infer<typeof updateSubscriptionSchema>;
