'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/infrastructure/supabase/server';
import { num } from '@/infrastructure/supabase/mappers';
import { SupabaseAccountRepository } from '@/infrastructure/supabase/repositories/SupabaseAccountRepository';
import { AdjustAccountBalance } from '@/application/use-cases/accounts/BalanceUseCases';

const schema = z.object({
  accountId: z.string().uuid(),
  statementBalance: z.coerce.number().finite(),
  reconciledOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().trim().max(500).nullable().optional(),
  /** true = además de registrar la conciliación, corregir el saldo con un ajuste. */
  adjust: z.boolean().optional(),
});

/**
 * Registra el saldo real que muestra el banco/billetera y la diferencia con
 * el saldo calculado. Por defecto NO ajusta nada: el usuario decide qué
 * movimiento falta registrar. Con `adjust`, corrige el saldo con un ajuste de
 * conciliación (no cuenta como ingreso ni gasto) y no borra movimientos.
 */
export async function reconcileAccountAction(
  input: z.input<typeof schema>
): Promise<{ error?: string; difference?: number; adjusted?: boolean }> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Datos inválidos.' };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'No autenticado.' };

  if (parsed.data.adjust) {
    try {
      const difference = await new AdjustAccountBalance(new SupabaseAccountRepository(supabase)).execute({
        accountId: parsed.data.accountId,
        actualBalance: parsed.data.statementBalance,
        date: parsed.data.reconciledOn,
        notes: parsed.data.notes ?? null,
      });
      for (const path of [
        '/accounts',
        '/dashboard',
        '/net-worth',
        '/plan',
        '/progress',
        '/transactions',
      ] as const)
        revalidatePath(path);
      return { difference, adjusted: true };
    } catch (error) {
      if (error instanceof z.ZodError) return { error: error.issues[0]?.message ?? 'Datos inválidos.' };
      return { error: error instanceof Error ? error.message : 'No se pudo ajustar el saldo.' };
    }
  }

  // El saldo calculado se lee del servidor, no del cliente.
  const { data: balance } = await supabase
    .from('v_account_balances')
    .select('current_balance')
    .eq('account_id', parsed.data.accountId)
    .eq('user_id', user.id)
    .maybeSingle();
  if (!balance) return { error: 'Cuenta no encontrada.' };
  const computed = num(balance.current_balance);

  const { error } = await supabase.from('account_reconciliations').insert({
    user_id: user.id,
    account_id: parsed.data.accountId,
    reconciled_on: parsed.data.reconciledOn,
    statement_balance: parsed.data.statementBalance,
    computed_balance: computed,
    notes: parsed.data.notes ?? null,
  });
  if (error) {
    console.error('[reconcileAccountAction]', error.code);
    return { error: 'No se pudo registrar la conciliación.' };
  }
  for (const path of ['/accounts', '/dashboard', '/net-worth', '/plan', '/progress'] as const)
    revalidatePath(path);
  return { difference: Math.round((parsed.data.statementBalance - computed) * 100) / 100 };
}
