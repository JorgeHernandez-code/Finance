'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { recordLoanReceivedAction } from '@/app/(dashboard)/debts/actions';
import type { Debt } from '@/domain/entities/Debt';
import { formatMaybeMoney, formatMoney } from '@/shared/lib/format';
import { todayIso } from '@/shared/lib/dates';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/presentation/components/ui/dialog';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { Field, SelectField } from '../shared/FormField';
import type { PaymentAccountOption } from './AddPaymentDialog';

interface Props {
  debt: Debt | null;
  accounts: PaymentAccountOption[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

/**
 * Llegó el dinero de un préstamo por recibir: sube el saldo de la cuenta,
 * pero no es ingreso (no cuenta en reportes, racha ni salud financiera).
 */
export function LoanReceivedDialog({ debt, accounts, onOpenChange, onSaved }: Props) {
  const [accountId, setAccountId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [submitting, setSubmitting] = useState(false);

  const options = accounts.filter((a) => !debt || a.currency === debt.currency);

  useEffect(() => {
    if (!debt) return;
    setAccountId(debt.disbursement?.accountId ?? null);
    setAmount(debt.disbursement ? String(debt.disbursement.amount) : '');
    setDate(todayIso());
  }, [debt]);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!debt || !accountId) {
      toast.error('Elige la cuenta donde llegó.');
      return;
    }
    setSubmitting(true);
    const result = await recordLoanReceivedAction({
      debtId: debt.id,
      accountId,
      amount: Number(amount),
      date,
    });
    setSubmitting(false);
    if (result.error) {
      toast.error(result.error);
      return;
    }
    toast.success('Préstamo registrado. Sube el saldo de la cuenta, pero no cuenta como ingreso.');
    onSaved();
  }

  return (
    <Dialog open={!!debt} onOpenChange={(open) => !open && onOpenChange(false)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Llegó el préstamo</DialogTitle>
          <DialogDescription>
            {debt && (
              <>
                {debt.creditorName}: se esperaban{' '}
                {debt.disbursement ? formatMoney(debt.disbursement.amount, debt.currency) : 'un monto'}. Debes
                devolver {formatMaybeMoney(debt.remainingBalance, debt.currency, 'un monto por confirmar')}.
                El dinero sube el saldo de la cuenta, pero no es ingreso.
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <SelectField
            label="Cuenta donde llegó"
            value={accountId}
            onChange={setAccountId}
            options={options.map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }))}
            emptyLabel="Elige una cuenta"
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Monto recibido" htmlFor="loan-amount">
              <Input
                id="loan-amount"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </Field>
            <Field label="Fecha" htmlFor="loan-date">
              <Input
                id="loan-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Guardando…' : 'Registrar'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
