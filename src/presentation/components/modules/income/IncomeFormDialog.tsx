'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { saveIncomeSourceAction } from '@/app/(dashboard)/income/actions';
import type { IncomeKind, IncomeSchedule, SnapshotIncomeSource } from '@/domain/finance/snapshot';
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

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: SnapshotIncomeSource | null;
  accounts: { id: string; name: string; currency: string }[];
}

const KIND_OPTIONS: { value: IncomeKind; label: string }[] = [
  { value: 'salary', label: 'Sueldo (nómina)' },
  { value: 'remittance', label: 'Remesa entre mis cuentas' },
  { value: 'bonus', label: 'Pago único (prima, bono…)' },
  { value: 'other', label: 'Otro ingreso fijo' },
];

const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v));
const str = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));

/** Formulario de ingreso esperado. Los campos dependen del tipo. */
export function IncomeFormDialog({ open, onOpenChange, editing, accounts }: Props) {
  const [kind, setKind] = useState<IncomeKind>('salary');
  const [name, setName] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [sourceAccountId, setSourceAccountId] = useState<string | null>(null);
  const [currency, setCurrency] = useState('COP');
  const [amount, setAmount] = useState('');
  const [schedule, setSchedule] = useState<IncomeSchedule>('semimonthly');
  const [payDay, setPayDay] = useState('30');
  const [expectedDate, setExpectedDate] = useState('');
  const [gross, setGross] = useState('');
  const [healthPct, setHealthPct] = useState('4');
  const [pensionPct, setPensionPct] = useState('4');
  const [transport, setTransport] = useState(true);
  const [transportOverride, setTransportOverride] = useState('');
  const [employmentStart, setEmploymentStart] = useState('');
  const [contractType, setContractType] = useState<'labor' | 'services' | 'unknown'>('unknown');
  const [integral, setIntegral] = useState(false);
  const [fee, setFee] = useState('');
  const [estimate, setEstimate] = useState(false);
  const [pending, setPending] = useState(false);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const e = editing;
    setKind(e?.kind ?? 'salary');
    setName(e?.name ?? '');
    setAccountId(e?.accountId ?? null);
    setSourceAccountId(e?.sourceAccountId ?? null);
    setCurrency(e?.currency ?? 'COP');
    setAmount(str(e?.amount));
    setSchedule(e?.schedule ?? 'semimonthly');
    setPayDay(str(e?.payDay ?? 30));
    setExpectedDate(e?.expectedDate ?? '');
    setGross(str(e?.grossSalary));
    setHealthPct(str(e?.healthPct ?? 4));
    setPensionPct(str(e?.pensionPct ?? 4));
    setTransport(e?.transportAllowance ?? true);
    setTransportOverride(str(e?.transportAllowanceOverride));
    setEmploymentStart(e?.employmentStart ?? '');
    setContractType(e?.contractType ?? 'unknown');
    setIntegral(e?.integralSalary ?? false);
    setFee(str(e?.feeAmount));
    setEstimate(e?.amountIsEstimate ?? false);
    setPending(e?.status === 'pending_confirmation');
    setNotes(e?.notes ?? '');
  }, [open, editing]);

  // La moneda sigue a la cuenta (en remesas, a la cuenta de origen).
  useEffect(() => {
    const ref = kind === 'remittance' ? sourceAccountId : accountId;
    const acc = accounts.find((a) => a.id === ref);
    if (acc) setCurrency(acc.currency);
  }, [kind, accountId, sourceAccountId, accounts]);

  const isSalary = kind === 'salary';
  const effectiveSchedule: IncomeSchedule =
    kind === 'bonus' ? 'once' : kind === 'remittance' ? 'monthly' : schedule;

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    const result = await saveIncomeSourceAction(
      {
        name,
        kind,
        accountId,
        sourceAccountId: kind === 'remittance' ? sourceAccountId : null,
        currency,
        amount: isSalary ? null : numOrNull(amount),
        schedule: effectiveSchedule,
        payDay: effectiveSchedule === 'once' ? null : numOrNull(payDay),
        expectedDate: effectiveSchedule === 'once' ? expectedDate || null : null,
        grossSalary: isSalary ? numOrNull(gross) : null,
        healthPct: Number(healthPct || 0),
        pensionPct: Number(pensionPct || 0),
        transportAllowance: isSalary && transport,
        transportAllowanceOverride: isSalary ? numOrNull(transportOverride) : null,
        employmentStart: isSalary ? employmentStart || null : null,
        contractType,
        integralSalary: integral,
        feeAmount: kind === 'remittance' ? numOrNull(fee) : null,
        status: pending
          ? 'pending_confirmation'
          : editing && editing.status !== 'pending_confirmation'
            ? editing.status
            : 'active',
        amountIsEstimate: estimate,
        notes: notes.trim() || null,
      },
      editing?.id
    );
    setSaving(false);
    if (result.error) {
      toast.error(result.error);
      return;
    }
    toast.success('Ingreso guardado.');
    onOpenChange(false);
  }

  const accountOptions = accounts.map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? 'Editar ingreso' : 'Nuevo ingreso esperado'}</DialogTitle>
          <DialogDescription>
            Es una proyección: el dinero entra a la cuenta solo cuando confirmas lo que recibiste.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <SelectField
            label="Tipo"
            value={kind}
            onChange={(v) => v && setKind(v as IncomeKind)}
            options={KIND_OPTIONS}
          />
          <Field label="Nombre" htmlFor="inc-name">
            <Input
              id="inc-name"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>

          {kind === 'remittance' ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <SelectField
                label="Sale de"
                value={sourceAccountId}
                onChange={setSourceAccountId}
                emptyLabel="Elegir…"
                options={accountOptions}
              />
              <SelectField
                label="Llega a"
                value={accountId}
                onChange={setAccountId}
                emptyLabel="Elegir…"
                options={accountOptions.filter((o) => o.value !== sourceAccountId)}
              />
            </div>
          ) : (
            <SelectField
              label="Cuenta donde entra"
              value={accountId}
              onChange={setAccountId}
              emptyLabel="Elegir…"
              options={accountOptions}
            />
          )}

          {isSalary && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label={`Salario bruto mensual (${currency})`} htmlFor="inc-gross">
                  <Input
                    id="inc-gross"
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={gross}
                    onChange={(e) => setGross(e.target.value)}
                  />
                </Field>
                <Field
                  label="Fecha de ingreso al trabajo"
                  htmlFor="inc-start"
                  hint="Para meses proporcionales y prima."
                >
                  <Input
                    id="inc-start"
                    type="date"
                    value={employmentStart}
                    onChange={(e) => setEmploymentStart(e.target.value)}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Salud (%)" htmlFor="inc-health">
                  <Input
                    id="inc-health"
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={healthPct}
                    onChange={(e) => setHealthPct(e.target.value)}
                  />
                </Field>
                <Field label="Pensión (%)" htmlFor="inc-pension">
                  <Input
                    id="inc-pension"
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={pensionPct}
                    onChange={(e) => setPensionPct(e.target.value)}
                  />
                </Field>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={transport} onChange={(e) => setTransport(e.target.checked)} />
                Recibo auxilio de transporte (valor legal del año)
              </label>
              {transport && (
                <Field
                  label="Auxilio manual (opcional)"
                  htmlFor="inc-transport"
                  hint="Déjalo vacío para usar el valor legal configurado para cada año."
                >
                  <Input
                    id="inc-transport"
                    type="number"
                    min="0"
                    step="1"
                    value={transportOverride}
                    onChange={(e) => setTransportOverride(e.target.value)}
                  />
                </Field>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <SelectField
                  label="Contrato"
                  value={contractType}
                  onChange={(v) => v && setContractType(v as typeof contractType)}
                  options={[
                    { value: 'labor', label: 'Laboral' },
                    { value: 'services', label: 'Prestación de servicios' },
                    { value: 'unknown', label: 'Por confirmar' },
                  ]}
                />
                <label className="flex items-center gap-2 pt-6 text-sm">
                  <input type="checkbox" checked={integral} onChange={(e) => setIntegral(e.target.checked)} />
                  Salario integral
                </label>
              </div>
            </>
          )}

          {!isSalary && (
            <Field
              label={kind === 'remittance' ? `Monto que envías (${currency})` : `Monto (${currency})`}
              htmlFor="inc-amount"
              hint={kind === 'bonus' ? 'Estimado; confirmarás el valor real al recibirlo.' : undefined}
            >
              <Input
                id="inc-amount"
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </Field>
          )}
          {kind === 'remittance' && (
            <Field
              label={`Comisión aproximada (${currency})`}
              htmlFor="inc-fee"
              hint="Se registra como gasto aparte cuando registras la transferencia."
            >
              <Input
                id="inc-fee"
                type="number"
                min="0"
                step="0.01"
                value={fee}
                onChange={(e) => setFee(e.target.value)}
              />
            </Field>
          )}

          {effectiveSchedule === 'once' ? (
            <Field label="Fecha esperada o límite" htmlFor="inc-date">
              <Input
                id="inc-date"
                type="date"
                required
                value={expectedDate}
                onChange={(e) => setExpectedDate(e.target.value)}
              />
            </Field>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {kind !== 'remittance' && (
                <SelectField
                  label="Frecuencia"
                  value={schedule}
                  onChange={(v) => v && setSchedule(v as IncomeSchedule)}
                  options={[
                    { value: 'semimonthly', label: 'Quincenal (15 y otro día)' },
                    { value: 'monthly', label: 'Mensual' },
                  ]}
                />
              )}
              <Field
                label={
                  schedule === 'semimonthly' && kind !== 'remittance' ? 'Día del 2º pago' : 'Día del mes'
                }
                htmlFor="inc-day"
              >
                <Input
                  id="inc-day"
                  type="number"
                  min="1"
                  max="31"
                  required
                  value={payDay}
                  onChange={(e) => setPayDay(e.target.value)}
                />
              </Field>
            </div>
          )}

          <div className="flex flex-col gap-2 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={estimate} onChange={(e) => setEstimate(e.target.checked)} />
              El monto es aproximado
            </label>
            {effectiveSchedule === 'once' && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={pending} onChange={(e) => setPending(e.target.checked)} />
                Pendiente de confirmar (no cuenta como ingreso hasta que lo confirmes)
              </label>
            )}
          </div>
          <Field label="Notas (opcional)" htmlFor="inc-notes">
            <Input id="inc-notes" maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Guardando…' : 'Guardar'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
