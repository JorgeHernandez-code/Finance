import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { formatMoney } from '@/shared/lib/format';
import type { CurrencyTotals } from '@/shared/lib/money';
import { MoneyByCurrency } from './Money';

export interface MoneyVsDebtsProps {
  /** Suma de saldos ≥ 0 por moneda (dinero que existe). */
  realAvailable: CurrencyTotals;
  /** Saldo pendiente de las deudas abiertas por moneda. */
  owed: CurrencyTotals;
  /** Deudas abiertas sin saldo conocido (no están en el total). */
  unknownDebts: number;
  negativeAccounts: { id: string; name: string; currency: string; currentBalance: number }[];
}

/**
 * "Dinero disponible real" y "Lo que debo" lado a lado y NUNCA neteados:
 * el dinero de las cuentas existe hoy; las deudas se pagan con un plan.
 */
export function MoneyVsDebts({ realAvailable, owed, unknownDebts, negativeAccounts }: MoneyVsDebtsProps) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-md border border-border p-3">
          <p className="text-xs text-muted-foreground">Dinero disponible real</p>
          <MoneyByCurrency totals={realAvailable} empty="0" className="text-xl font-semibold" />
          <p className="mt-1 text-xs text-muted-foreground">Suma de tus cuentas con saldo ≥ 0.</p>
        </div>
        <div className="rounded-md border border-border p-3">
          <p className="text-xs text-muted-foreground">Lo que debo</p>
          <MoneyByCurrency totals={owed} empty="Sin deudas" className="text-xl font-semibold text-danger" />
          <p className="mt-1 text-xs text-muted-foreground">
            No se resta de tu dinero: se paga con el plan.
            {unknownDebts > 0 && ` ${unknownDebts} deuda(s) por confirmar no están en el total.`}
          </p>
          <Link href="/plan" className="text-xs font-medium text-primary hover:underline">
            Ver plan de pago →
          </Link>
        </div>
      </div>
      {negativeAccounts.length > 0 && (
        <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-xs">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
          <div>
            <p className="font-medium text-foreground">Cuentas en negativo (no se suman al disponible)</p>
            <ul className="mt-1 flex flex-col gap-0.5">
              {negativeAccounts.map((a) => (
                <li key={a.id}>
                  {a.name}: {formatMoney(a.currentBalance, a.currency)}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-muted-foreground">
              Una cuenta es dinero real y no puede tener menos de 0. Concíliala con su saldo real (ajuste de
              conciliación) o registra el ingreso que falta.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
