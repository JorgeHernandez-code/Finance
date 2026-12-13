import { addDaysIso, addMonthsIso, monthStart } from '@/shared/lib/dates';
import { expectedIncomeEvents, incomeReminders } from '@/domain/finance/income';
import { primaEstimate, salaryMonth } from '@/domain/finance/payroll';
import { IncomeView } from '@/presentation/components/modules/income/IncomeView';
import { loadFinance } from '../_lib/loadFinance';

export const metadata = { title: 'Ingresos' };

export default async function IncomePage() {
  const { snapshot } = await loadFinance();
  const today = snapshot.today;
  const next = addMonthsIso(monthStart(today), 1);
  const [year, month] = today.split('-').map(Number) as [number, number];
  const sources = snapshot.incomeSources ?? [];

  const salary = Object.fromEntries(
    sources
      .filter((s) => s.kind === 'salary')
      .map((s) => [
        s.id,
        {
          thisMonth: salaryMonth(s, today),
          nextMonth: salaryMonth(s, next),
          prima: primaEstimate(s, year, month <= 6 ? 1 : 2),
        },
      ])
  );
  const received = Object.fromEntries(
    sources.map((s) => [
      s.id,
      snapshot.transactions
        .filter((t) => t.incomeSourceId === s.id)
        .slice(0, 6)
        .map((t) => ({ id: t.id, date: t.date, amount: t.amount, currency: t.currency })),
    ])
  );

  return (
    <IncomeView
      today={today}
      sources={sources}
      accounts={snapshot.accounts.map((a) => ({ id: a.id, name: a.name, currency: a.currency }))}
      salary={salary}
      received={received}
      upcoming={expectedIncomeEvents(snapshot, today, addDaysIso(today, 45))}
      reminders={incomeReminders(snapshot, 90)}
    />
  );
}
