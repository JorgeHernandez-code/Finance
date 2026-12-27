import { commuteCycleAmount } from '@/domain/finance/commute';
import type { SubscriptionInput } from '@/domain/repositories/ISubscriptionRepository';

/** Con calculadora de transporte, el monto lo calcula el dominio (el del formulario es solo vista previa). */
export function withCommuteAmount<T extends SubscriptionInput>(input: T): T {
  if (!input.commute || !input.billingCycle) return { ...input, commute: input.commute ?? null };
  const { amount } = commuteCycleAmount(input.commute, input.billingCycle);
  if (amount <= 0) throw new Error('El transporte calculado debe ser mayor a 0.');
  return { ...input, amount };
}
