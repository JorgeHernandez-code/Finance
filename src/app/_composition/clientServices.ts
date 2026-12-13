import { createClient } from '@/infrastructure/supabase/client';
import { SupabaseBrowserAuthService } from '@/infrastructure/supabase/SupabaseBrowserAuthService';
import { SupabaseAccountRepository } from '@/infrastructure/supabase/repositories/SupabaseAccountRepository';
import { SupabaseBudgetRepository } from '@/infrastructure/supabase/repositories/SupabaseBudgetRepository';
import { SupabaseCalendarRepository } from '@/infrastructure/supabase/repositories/SupabaseCalendarRepository';
import { SupabaseCategoryRepository } from '@/infrastructure/supabase/repositories/SupabaseCategoryRepository';
import { SupabaseClientRepository } from '@/infrastructure/supabase/repositories/SupabaseClientRepository';
import { SupabaseDebtRepository } from '@/infrastructure/supabase/repositories/SupabaseDebtRepository';
import { SupabaseInvestmentRepository } from '@/infrastructure/supabase/repositories/SupabaseInvestmentRepository';
import { SupabaseProfileRepository } from '@/infrastructure/supabase/repositories/SupabaseProfileRepository';
import { SupabaseReportRepository } from '@/infrastructure/supabase/repositories/SupabaseReportRepository';
import { SupabaseSavingsGoalRepository } from '@/infrastructure/supabase/repositories/SupabaseSavingsGoalRepository';
import { SupabaseSearchRepository } from '@/infrastructure/supabase/repositories/SupabaseSearchRepository';
import { SupabaseSubscriptionRepository } from '@/infrastructure/supabase/repositories/SupabaseSubscriptionRepository';
import { SupabaseTransactionRepository } from '@/infrastructure/supabase/repositories/SupabaseTransactionRepository';
import type { ClientServices } from '@/presentation/providers/ServicesProvider';

/**
 * Raíz de composición del lado del cliente: único lugar (junto con los
 * Server Actions y páginas de src/app) donde se conocen las clases de Supabase.
 */
export function createClientServices(): ClientServices {
  const supabase = createClient();
  return {
    accounts: new SupabaseAccountRepository(supabase),
    budgets: new SupabaseBudgetRepository(supabase),
    calendar: new SupabaseCalendarRepository(supabase),
    categories: new SupabaseCategoryRepository(supabase),
    clients: new SupabaseClientRepository(supabase),
    debts: new SupabaseDebtRepository(supabase),
    investments: new SupabaseInvestmentRepository(supabase),
    profile: new SupabaseProfileRepository(supabase),
    reports: new SupabaseReportRepository(supabase),
    savingsGoals: new SupabaseSavingsGoalRepository(supabase),
    search: new SupabaseSearchRepository(supabase),
    subscriptions: new SupabaseSubscriptionRepository(supabase),
    transactions: new SupabaseTransactionRepository(supabase),
    browserAuth: new SupabaseBrowserAuthService(supabase),
  };
}
