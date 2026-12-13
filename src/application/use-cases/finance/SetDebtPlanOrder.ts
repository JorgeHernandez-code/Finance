import { z } from 'zod';
import type { IProfileRepository } from '@/domain/repositories/IProfileRepository';
import { DEFAULT_PLAN_ORDER } from '@/domain/finance/debtPlan';

const orderSchema = z
  .array(z.enum(['overdue', 'essential', 'interest', 'demanding', 'other', 'family']))
  .length(DEFAULT_PLAN_ORDER.length)
  .refine((o) => new Set(o).size === o.length, 'Orden inválido.');

/** Guarda el orden de prioridad de los grupos del plan de pago. */
export class SetDebtPlanOrder {
  constructor(private readonly profiles: IProfileRepository) {}

  execute(userId: string, order: unknown): Promise<void> {
    return this.profiles.setDebtPlanOrder(userId, orderSchema.parse(order));
  }
}
