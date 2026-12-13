'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { Bell, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  deleteIncomeSourceAction,
  recordIncomeReceiptAction,
  setIncomeStatusAction,
} from '@/app/(dashboard)/income/actions';
import type { IncomeEvent } from '@/domain/finance/income';
import type { PayrollReminder, PrimaEstimate, SalaryMonth } from '@/domain/finance/payroll';
import type { SnapshotIncomeSource } from '@/domain/finance/snapshot';
import { formatMaybeMoney, formatMoney } from '@/shared/lib/format';
import { Card, CardContent, CardHeader, CardTitle } from '@/presentation/components/ui/card';
import { Badge } from '@/presentation/components/ui/badge';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/presentation/components/ui/dialog';
import { Field } from '../shared/FormField';
import { TransferDialog } from '../transactions/TransferDialog';
import { IncomeFormDialog } from './IncomeFormDialog';

type AccountOption = { id: string; name: string; currency: string };

interface Props {
  today: string;
  sources: SnapshotIncomeSource[];
  accounts: AccountOption[];
  salary: Record<
    string,
    { thisMonth: SalaryMonth | null; nextMonth: SalaryMonth | null; prima: PrimaEstimate | null }
  >;
  received: Record<string, { id: string; date: string; amount: number; currency: string }[]>;
  upcoming: IncomeEvent[];
  reminders: PayrollReminder[];
}

const dateLabel = (iso: string) => format(parseISO(iso), "d 'de' MMM", { locale: es });

const KIND_LABEL: Record<SnapshotIncomeSource['kind'], string> = {
  salary: 'Sueldo',
  remittance: 'Remesa',
  bonus: 'Pago único',
  other: 'Ingreso fijo',
};
const STATUS_LABEL: Record<SnapshotIncomeSource['status'], string> = {
  active: 'Activo',
  pending_confirmation: 'Pendiente de confirmar',
  received: 'Recibido',
  paused: 'Pausado',
  cancelled: 'Cancelado',
};

function SalaryBreakdown({ month, currency }: { month: SalaryMonth; currency: string }) {
  return (
    <div className="rounded-md border border-border p-3 text-xs">
      <p className="mb-1 font-medium text-foreground">
        {format(parseISO(month.month), 'MMMM yyyy', { locale: es })}
        {month.proportional && (
          <Badge variant="warning" className="ml-2">
            Proporcional · por confirmar
          </Badge>
        )}
      </p>
      <ul className="flex flex-col gap-0.5">
        {month.payments.map((p) => (
          <li key={p.date} className="flex justify-between gap-2">
            <span className="text-muted-foreground">Pago del {dateLabel(p.date)}</span>
            <span className="tabular font-medium">{formatMoney(p.net, currency)}</span>
          </li>
        ))}
        <li className="flex justify-between gap-2 border-t border-border pt-1">
          <span className="text-muted-foreground">Neto del mes</span>
          <span className="tabular font-semibold">{formatMoney(month.net, currency)}</span>
        </li>
      </ul>
      <details className="mt-2">
        <summary className="cursor-pointer text-muted-foreground">Ver el cálculo</summary>
        <ul className="mt-1 list-disc pl-4 text-muted-foreground">
          {month.explanation.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function ReceiptDialog({
  event,
  accounts,
  onOpenChange,
}: {
  event: (IncomeEvent & { name: string }) | null;
  accounts: AccountOption[];
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState('');
  const [key, setKey] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!event) return;
    setAmount(event.amount ? String(event.amount) : '');
    setDate(event.date);
    setKey(crypto.randomUUID());
  }, [event]);

  const account = accounts.find((a) => a.id === event?.accountId);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!event) return;
    setSaving(true);
    const result = await recordIncomeReceiptAction({
      incomeId: event.incomeId,
      amount: Number(amount),
      date,
      accountId: event.accountId,
      idempotencyKey: key,
    });
    setSaving(false);
    if (result.error) {
      toast.error(result.error);
      return;
    }
    toast.success('Ingreso registrado en la cuenta.');
    onOpenChange(false);
    router.refresh();
  }

  return (
    <Dialog open={!!event} onOpenChange={(o) => !o && onOpenChange(false)}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Confirmar lo recibido</DialogTitle>
          <DialogDescription>
            {event?.name}
            {account ? ` → ${account.name}` : ''}. Escribe el valor REAL que llegó (el sugerido es una
            estimación).
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <Field
            label={`Monto recibido (${account?.currency ?? event?.currency ?? ''})`}
            htmlFor="rec-amount"
          >
            <Input
              id="rec-amount"
              type="number"
              min="0.01"
              step="0.01"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field label="Fecha" htmlFor="rec-date">
            <Input
              id="rec-date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
          {!account && (
            <p className="text-xs text-warning">Este ingreso no tiene cuenta: edítalo y elige una.</p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving || !account || !key}>
              {saving ? 'Guardando…' : 'Registrar ingreso'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function IncomeView({ today, sources, accounts, salary, received, upcoming, reminders }: Props) {
  const router = useRouter();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<SnapshotIncomeSource | null>(null);
  const [receipt, setReceipt] = useState<IncomeEvent | null>(null);
  const [remittance, setRemittance] = useState<IncomeEvent | null>(null);
  const accountName = (id: string | null) => accounts.find((a) => a.id === id)?.name ?? 'Sin cuenta';

  async function setStatus(id: string, status: SnapshotIncomeSource['status']) {
    const result = await setIncomeStatusAction(id, status);
    if (result.error) toast.error(result.error);
    else router.refresh();
  }

  async function remove(source: SnapshotIncomeSource) {
    if (!window.confirm(`¿Eliminar "${source.name}"? Los ingresos ya registrados se conservan.`)) return;
    const result = await deleteIncomeSourceAction(source.id);
    if (result.error) toast.error(result.error);
    else router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Ingresos</h1>
          <p className="text-sm text-muted-foreground">
            Lo que esperas recibir. Nada entra a tus cuentas hasta que confirmas el valor real.
          </p>
        </div>
        <Button
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
        >
          <Plus className="size-4" /> Nuevo ingreso
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle>Próximos 45 días</CardTitle>
          </CardHeader>
          <CardContent>
            {upcoming.length === 0 ? (
              <p className="text-sm text-muted-foreground">No hay ingresos esperados en este periodo.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {upcoming.map((e) => (
                  <li
                    key={e.key}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                  >
                    <span>
                      <span className="block font-medium">
                        {e.name}
                        {e.pendingConfirmation && (
                          <Badge variant="warning" className="ml-2">
                            Por confirmar
                          </Badge>
                        )}
                        {e.estimate && !e.pendingConfirmation && (
                          <Badge variant="outline" className="ml-2">
                            Estimado
                          </Badge>
                        )}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {dateLabel(e.date)} · {accountName(e.accountId)}
                        {e.remittance &&
                          ` · sale ${formatMaybeMoney(e.remittance.sentAmount, e.remittance.sentCurrency)} de ${accountName(e.remittance.sourceAccountId)}`}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="tabular font-semibold">
                        {e.amount === null ? 'Por confirmar' : formatMoney(e.amount, e.currency)}
                      </span>
                      {e.remittance ? (
                        <Button size="sm" variant="outline" onClick={() => setRemittance(e)}>
                          Registrar envío
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => setReceipt(e)}>
                          {e.pendingConfirmation ? 'Confirmar' : 'Lo recibí'}
                        </Button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="inline-flex items-center gap-1.5">
              <Bell className="size-4" /> Recordatorios
            </CardTitle>
          </CardHeader>
          <CardContent>
            {reminders.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nada en los próximos 90 días.</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {reminders.map((r) => (
                  <li key={r.key}>
                    <span className="flex justify-between gap-2">
                      <span className="font-medium">{r.title}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{dateLabel(r.date)}</span>
                    </span>
                    {r.detail && <span className="block text-xs text-muted-foreground">{r.detail}</span>}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {sources.length === 0 ? (
        <div className="glass rounded-lg p-10 text-center text-sm text-muted-foreground">
          Registra tu sueldo, remesas o pagos esperados para que el plan sepa con cuánto cuentas cada
          quincena.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {sources.map((s) => {
            const sal = salary[s.id];
            const history = received[s.id] ?? [];
            return (
              <Card
                key={s.id}
                className={s.status === 'cancelled' || s.status === 'paused' ? 'opacity-70' : ''}
              >
                <CardContent className="flex flex-col gap-3 p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">{s.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {KIND_LABEL[s.kind]} ·{' '}
                        {s.kind === 'remittance'
                          ? `${accountName(s.sourceAccountId)} → ${accountName(s.accountId)}`
                          : accountName(s.accountId)}
                        {s.schedule === 'once' && s.expectedDate && ` · ${dateLabel(s.expectedDate)}`}
                        {s.schedule !== 'once' &&
                          s.payDay &&
                          ` · día ${s.schedule === 'semimonthly' ? `15 y ${s.payDay}` : s.payDay}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Badge
                        variant={
                          s.status === 'active'
                            ? 'success'
                            : s.status === 'pending_confirmation'
                              ? 'warning'
                              : 'outline'
                        }
                      >
                        {STATUS_LABEL[s.status]}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        onClick={() => {
                          setEditing(s);
                          setFormOpen(true);
                        }}
                      >
                        <Pencil className="size-4" />
                        <span className="sr-only">Editar</span>
                      </Button>
                      <Button variant="ghost" size="icon" className="size-8" onClick={() => remove(s)}>
                        <Trash2 className="size-4" />
                        <span className="sr-only">Eliminar</span>
                      </Button>
                    </div>
                  </div>

                  {s.kind !== 'salary' && (
                    <p className="text-sm">
                      {s.kind === 'remittance' ? 'Envías ' : ''}
                      <span className="tabular font-semibold">{formatMaybeMoney(s.amount, s.currency)}</span>
                      {s.amountIsEstimate && ' (aprox.)'}
                      {s.kind === 'remittance' && s.feeAmount
                        ? ` · comisión aprox. ${formatMoney(s.feeAmount, s.currency)}`
                        : ''}
                    </p>
                  )}

                  {sal?.thisMonth && <SalaryBreakdown month={sal.thisMonth} currency={s.currency} />}
                  {sal?.nextMonth && <SalaryBreakdown month={sal.nextMonth} currency={s.currency} />}
                  {sal?.prima && (
                    <div className="rounded-md border border-dashed border-border p-3 text-xs">
                      <p className="font-medium text-foreground">
                        Prima de servicios (semestre {sal.prima.half}):{' '}
                        {formatMaybeMoney(sal.prima.amount, s.currency)} · límite{' '}
                        {dateLabel(sal.prima.deadline)}
                      </p>
                      <ul className="mt-1 list-disc pl-4 text-muted-foreground">
                        {sal.prima.explanation.map((l) => (
                          <li key={l}>{l}</li>
                        ))}
                      </ul>
                      <p className="mt-1 text-muted-foreground">
                        Es un estimado: no cuenta como ingreso hasta que confirmes lo que te pagaron.
                      </p>
                    </div>
                  )}

                  {history.length > 0 && (
                    <div className="text-xs text-muted-foreground">
                      Recibido:{' '}
                      {history
                        .map((h) => `${dateLabel(h.date)} ${formatMoney(h.amount, h.currency)}`)
                        .join(' · ')}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {s.status === 'active' && s.schedule !== 'once' && (
                      <Button size="sm" variant="outline" onClick={() => setStatus(s.id, 'paused')}>
                        Pausar
                      </Button>
                    )}
                    {s.status === 'paused' && (
                      <Button size="sm" variant="outline" onClick={() => setStatus(s.id, 'active')}>
                        Reactivar
                      </Button>
                    )}
                    {s.status === 'pending_confirmation' && (
                      <Button size="sm" variant="outline" onClick={() => setStatus(s.id, 'cancelled')}>
                        No la recibí / no aplica
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Hoy: {dateLabel(today)}. Los cálculos de nómina usan base comercial de 30 días.
      </p>

      <IncomeFormDialog
        open={formOpen}
        onOpenChange={(o) => {
          setFormOpen(o);
          if (!o) router.refresh();
        }}
        editing={editing}
        accounts={accounts}
      />
      <ReceiptDialog event={receipt} accounts={accounts} onOpenChange={(o) => !o && setReceipt(null)} />
      <TransferDialog
        open={!!remittance}
        onOpenChange={(o) => !o && setRemittance(null)}
        accounts={accounts}
        onSaved={() => router.refresh()}
        preset={
          remittance?.remittance
            ? {
                fromAccountId: remittance.remittance.sourceAccountId,
                toAccountId: remittance.accountId,
                amountOut: remittance.remittance.sentAmount,
                feeAmount: remittance.remittance.fee,
                description: remittance.name,
              }
            : undefined
        }
      />
    </div>
  );
}
