import type { NegativeBalanceWarning } from '@/application/use-cases/accounts/BalanceUseCases';
import { formatMoney } from '@/shared/lib/format';

/**
 * Las cuentas son dinero real: si un pago la dejaría bajo cero, se avisa y se
 * pide confirmación explícita en vez de dejarla en negativo en silencio.
 */
export function confirmNegativeBalance(w: NegativeBalanceWarning): boolean {
  return window.confirm(
    [
      `${w.name} quedaría en ${formatMoney(w.after, w.currency)} (saldo actual: ${formatMoney(w.balance, w.currency)}).`,
      '',
      'Una cuenta no puede tener menos de 0: normalmente falta registrar el ingreso que pagó esto, o conciliar la cuenta con su saldo real.',
      '',
      '¿Registrarlo de todas formas?',
    ].join('\n')
  );
}

/**
 * Ejecuta una acción protegida: si devuelve `negativeWarning`, pide
 * confirmación y la repite con `confirmNegative: true`. Devuelve null si el
 * usuario cancela.
 */
export async function withNegativeGuard<R extends { negativeWarning?: NegativeBalanceWarning }>(
  run: (confirmNegative: boolean) => Promise<R>
): Promise<R | null> {
  const first = await run(false);
  if (!first.negativeWarning) return first;
  if (!confirmNegativeBalance(first.negativeWarning)) return null;
  return run(true);
}
