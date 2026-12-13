import { buildPlan } from '@/domain/finance/plan';
import { buildDebtPayoffPlan } from '@/domain/finance/debtPlan';
import { monthlyCommitments } from '@/domain/finance/cashflow';
import { isMonthCloseWindow } from '@/domain/finance/plan';
import { monthStart, weekStart } from '@/shared/lib/dates';
import { PlanView } from '@/presentation/components/modules/plan/PlanView';
import { loadFinance } from '../_lib/loadFinance';

export const metadata = { title: 'Mi plan' };

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ share?: string }> }) {
  const { snapshot } = await loadFinance();
  const shareParam = Number((await searchParams).share);
  const share =
    Number.isFinite(shareParam) && shareParam >= 0 && shareParam <= 100 ? shareParam / 100 : undefined;
  const done = (key: string, since: string) =>
    snapshot.checkins.some((c) => c.actionKey === key && c.completedAt.slice(0, 10) >= since);
  return (
    <PlanView
      plan={buildPlan(snapshot)}
      payoff={buildDebtPayoffPlan(snapshot, { share })}
      commitments={monthlyCommitments(snapshot)}
      defaultCurrency={snapshot.defaultCurrency}
      checkins={{
        weekly_review: done('weekly_review', weekStart(snapshot.today)),
        obligations_review: done('obligations_review', weekStart(snapshot.today)),
        monthly_close: done('monthly_close', monthStart(snapshot.today)),
        subscriptions_review: done('subscriptions_review', monthStart(snapshot.today)),
      }}
      monthCloseWindow={isMonthCloseWindow(snapshot.today)}
    />
  );
}
