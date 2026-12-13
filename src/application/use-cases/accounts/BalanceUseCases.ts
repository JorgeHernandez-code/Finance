import { z } from 'zod';
import type { AccountBalance, IAccountRepository } from '@/domain/repositories/IAccountRepository';
import { wouldGoNegative } from '@/domain/finance/availability';

export interface NegativeBalanceWarning extends AccountBalance {
  /** Saldo que quedaría (negativo). */
  after: number;
}

/**
 * Las cuentas representan dinero real: un pago que la deja bajo cero no se
 * registra en silencio. Devuelve la advertencia (o null si no queda en negativo).
 */
export class CheckOutflow {
  constructor(private readonly accounts: IAccountRepository) {}

  async execute(userId: string, accountId: string, amount: number): Promise<NegativeBalanceWarning | null> {
    const current = await this.accounts.getBalance(userId, accountId);
    if (!current) return null;
    const after = wouldGoNegative(current.balance, amount);
    return after === null ? null : { ...current, after };
  }
}

const adjustmentSchema = z.object({
  accountId: z.string().uuid(),
  actualBalance: z.coerce.number().finite().min(0, 'El saldo real de una cuenta no puede ser negativo.'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida.'),
  notes: z.string().trim().max(500).nullable().default(null),
});

/** Ajuste de conciliación: corrige el saldo sin contar como ingreso ni gasto. */
export class AdjustAccountBalance {
  constructor(private readonly accounts: IAccountRepository) {}

  execute(raw: z.input<typeof adjustmentSchema>): Promise<number> {
    return this.accounts.adjustBalance(adjustmentSchema.parse(raw));
  }
}
