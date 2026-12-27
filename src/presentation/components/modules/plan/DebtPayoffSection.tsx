'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { AlertTriangle, ArrowDown, ArrowUp } from 'lucide-react';
import { saveDebtPlanOrderAction } from '@/app/(dashboard)/plan/actions';
import type { Route } from 'next';
import { PLAN_GROUP_LABEL, type DebtPayoffPlan, type PlanShortfall } from '@/domain/finance/debtPlan';
import type { DebtPlanGroup } from '@/domain/finance/snapshot';
import { formatMaybeMoney, formatMoney } from '@/shared/lib/format';
import { cn } from '@/shared/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/presentation/components/ui/card';
import { Badge } from '@/presentation/components/ui/badge';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';

const day = (iso: string) => format(parseISO(iso), "d 'de' MMM", { locale: es });
const monthYear = (iso: string) => format(parseISO(iso), 'MMM yyyy', { locale: es });
const SHARES = [30, 50, 70, 90];

function OrderEditor({ order }: { order: DebtPlanGroup[] }) {
  const router = useRouter();
  const [current, setCurrent] = useState(order);
  const [pending, start] = useTransition();
  const dirty = current.join() !== order.join();

  function move(i: number, delta: number) {
    const next = [...current];
    const j = i + delta;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    setCurrent(next);
  }

  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-col gap-1 text-sm">
        {current.map((g, i) => (
          <li
            key={g}
            className="flex items-center justify-between gap-2 rounded-md border border-border px-2 py-1"
          >
            <span>
              {i + 1}. {PLAN_GROUP_LABEL[g]}
            </span>
            <span className="flex gap-1">
              <Button
                size="icon"
                variant="ghost"
                className="size-7"
                onClick={() => move(i, -1)}
                disabled={i === 0}
              >
                <ArrowUp className="size-3.5" />
                <span className="sr-only">Subir</span>
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="size-7"
                onClick={() => move(i, 1)}
                disabled={i === current.length - 1}
              >
                <ArrowDown className="size-3.5" />
                <span className="sr-only">Bajar</span>
              </Button>
            </span>
          </li>
        ))}
      </ol>
      {dirty && (
        <Button
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const result = await saveDebtPlanOrderAction(current);
              if (result.error) toast.error(result.error);
              else {
                toast.success('Orden guardado.');
                router.refresh();
              }
            })
          }
        >
          {pending ? 'Guardando…' : 'Guardar orden'}
        </Button>
      )}
    </div>
  );
}

const ADVICE: Record<PlanShortfall['advice'], { label: string; text: string }> = {
  negotiate: { label: 'Negociar', text: 'abona lo que alcanza y pide plazo para el resto' },
  cover: { label: 'Cubrir', text: 'es prioritaria: busca cómo cubrir lo que falta antes de la fecha' },
  pause: { label: 'Pausar', text: 'gasto no esencial: pausa o aplaza este cobro' },
};

export function DebtPayoffSection({
  plan,
  defaultCurrency,
}: {
  plan: DebtPayoffPlan;
  defaultCurrency: string;
}) {
  const sharePct = Math.round(plan.share * 100);
  const reserve = plan.reserve[defaultCurrency] ?? 0;
  const withParams = (share: number) =>
    (reserve > 0 ? `/plan?share=${share}&colchon=${reserve}` : `/plan?share=${share}`) as Route;
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>Plan de pago de deudas</CardTitle>
        <p className="text-xs text-muted-foreground">
          Por quincena (15 y fin de mes), con tus ingresos esperados menos recurrentes y cuotas fijas. Cada
          moneda por separado.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">De lo libre, a deudas:</span>
          {SHARES.map((p) => (
            <Link
              key={p}
              href={withParams(p)}
              scroll={false}
              className={cn(
                'rounded-md border px-2 py-1',
                p === sharePct ? 'border-primary bg-primary/10 font-medium text-primary' : 'border-border'
              )}
            >
              {p}%
            </Link>
          ))}
        </div>

        <form method="get" action="/plan" className="flex flex-wrap items-center gap-2 text-xs">
          <input type="hidden" name="share" value={sharePct} />
          <label htmlFor="colchon" className="text-muted-foreground">
            Colchón para vivir por quincena ({defaultCurrency}: comida, arriendo, servicios):
          </label>
          <Input
            id="colchon"
            name="colchon"
            type="number"
            min={0}
            step={1000}
            defaultValue={reserve || ''}
            placeholder="0"
            className="h-8 w-32"
          />
          <Button type="submit" size="sm" variant="outline">
            Recalcular
          </Button>
        </form>

        {plan.byCurrency.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Registra tus ingresos en{' '}
            <Link href="/income" className="text-primary hover:underline">
              Ingresos
            </Link>{' '}
            y tus deudas para ver el plan.
          </p>
        )}

        {plan.byCurrency.map((c) => (
          <section key={c.currency} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-semibold">Deudas en {c.currency}</h3>
              <span className="text-xs text-muted-foreground">
                Total {formatMoney(c.totalDebt, c.currency)}
                {c.totalDebtCop &&
                  ` · ≈ ${formatMoney(c.totalDebtCop.amount, 'COP')} con tasa ${c.totalDebtCop.rate} del ${c.totalDebtCop.rateDate}`}
                {' · '}
                {c.allPaidDate
                  ? `todas pagadas hacia ${monthYear(c.allPaidDate)}`
                  : 'fecha de salida: sin calcular'}
              </span>
            </div>
            {c.notes.map((n) => (
              <p key={n} className="flex items-start gap-2 text-xs text-warning">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {n}
              </p>
            ))}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {c.quincenas.map((q) => (
                <div key={q.label} className="rounded-md border border-border p-3 text-xs">
                  <p className="mb-1 font-medium text-foreground">
                    Quincena del {day(q.label)}
                    {q.estimated && (
                      <Badge variant="outline" className="ml-2">
                        Estimado
                      </Badge>
                    )}
                  </p>
                  <dl className="grid grid-cols-2 gap-x-2 gap-y-0.5">
                    {q.startingCash > 0 && (
                      <>
                        <dt className="text-muted-foreground">Tienes hoy</dt>
                        <dd className="tabular text-right">{formatMoney(q.startingCash, c.currency)}</dd>
                      </>
                    )}
                    <dt className="text-muted-foreground">Ingresos</dt>
                    <dd className="tabular text-right">{formatMoney(q.income, c.currency)}</dd>
                    {q.reserve > 0 && (
                      <>
                        <dt className="text-muted-foreground">Colchón para vivir</dt>
                        <dd className="tabular text-right">−{formatMoney(q.reserve, c.currency)}</dd>
                      </>
                    )}
                    <dt className="text-muted-foreground">Recurrentes</dt>
                    <dd className="tabular text-right">−{formatMoney(q.recurring, c.currency)}</dd>
                    <dt className="text-muted-foreground">Cuotas fijas</dt>
                    <dd className="tabular text-right">−{formatMoney(q.fixedDebt, c.currency)}</dd>
                    <dt className="font-medium">Libre</dt>
                    <dd className="tabular text-right font-medium">{formatMoney(q.free, c.currency)}</dd>
                    {q.shortfall > 0 && (
                      <>
                        <dt className="font-medium text-warning">No alcanza para</dt>
                        <dd className="tabular text-right font-medium text-warning">
                          {formatMoney(q.shortfall, c.currency)}
                        </dd>
                      </>
                    )}
                    <dt className="text-muted-foreground">Abono a deudas</dt>
                    <dd className="tabular text-right">{formatMoney(q.toDebts, c.currency)}</dd>
                    <dt className="font-medium text-success">Puedes gastar</dt>
                    <dd className="tabular text-right font-semibold text-success">
                      {formatMoney(q.canSpend, c.currency)}
                    </dd>
                  </dl>
                  {q.payments.length > 0 && (
                    <div className="mt-2 border-t border-border pt-1">
                      <p className="text-muted-foreground">Qué pagar primero:</p>
                      <ol className="list-decimal pl-4">
                        {q.payments.map((p, i) => (
                          <li key={`${p.debtId}-${p.type}-${i}`}>
                            {p.name}: {formatMoney(p.amount, c.currency)}
                            {p.type === 'fixed' ? ' (cuota fija)' : ' (abono extra)'}
                            {p.date ? ` · ${day(p.date)}` : ''}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                  {q.shortfalls.length > 0 && (
                    <div className="mt-2 border-t border-border pt-1">
                      <p className="text-warning">Negociar o aplazar:</p>
                      <ul className="flex flex-col gap-1">
                        {q.shortfalls.map((x, i) => (
                          <li key={`${x.debtId ?? x.recurringId ?? x.name}-${i}`}>
                            <Badge variant={x.advice === 'cover' ? 'warning' : 'outline'} className="mr-1">
                              {ADVICE[x.advice].label}
                            </Badge>
                            {x.name}
                            {x.date ? ` (${day(x.date)})` : ''}: de {formatMoney(x.due, c.currency)}
                            {x.pay > 0 ? `, paga ${formatMoney(x.pay, c.currency)}` : ''} y{' '}
                            {x.advice === 'pause' ? 'aplaza' : 'faltan'} {formatMoney(x.short, c.currency)}.
                            <span className="block text-muted-foreground">{ADVICE[x.advice].text}.</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-xs">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    <th className="py-1">#</th>
                    <th>Deuda</th>
                    <th>Grupo</th>
                    <th className="text-right">Saldo</th>
                    <th className="text-right">Cuota sugerida / quincena</th>
                    <th className="text-right">Salida estimada</th>
                  </tr>
                </thead>
                <tbody>
                  {c.debts.map((d) => (
                    <tr key={d.debtId} className="border-t border-border align-top">
                      <td className="py-1.5">{d.position ?? '—'}</td>
                      <td>
                        {d.name}
                        {d.assumptions.map((a) => (
                          <span key={a} className="block text-muted-foreground">
                            {a}
                          </span>
                        ))}
                      </td>
                      <td>{PLAN_GROUP_LABEL[d.group]}</td>
                      <td className="tabular text-right">
                        {d.balance === null ? (
                          <Badge variant="warning">Por confirmar</Badge>
                        ) : (
                          formatMoney(d.balance, c.currency)
                        )}
                      </td>
                      <td className="tabular text-right">
                        {formatMaybeMoney(d.suggestedPerQuincena, c.currency)}
                      </td>
                      <td className="text-right">
                        {d.payoffDate
                          ? monthYear(d.payoffDate)
                          : d.status === 'unknown_balance'
                            ? 'Por confirmar'
                            : 'Más de 10 años'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <p className="mb-2 text-sm font-medium">Orden de prioridad</p>
            <OrderEditor order={plan.order} />
          </div>
          <div className="flex flex-col gap-3 text-xs text-muted-foreground">
            <div>
              <p className="mb-1 text-sm font-medium text-foreground">Supuestos</p>
              <ul className="list-disc pl-4">
                {plan.assumptions.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
            {plan.toConfirm.length > 0 && (
              <div>
                <p className="mb-1 text-sm font-medium text-foreground">Por confirmar</p>
                <ul className="list-disc pl-4">
                  {plan.toConfirm.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
