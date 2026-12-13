'use client';

import { createContext, useContext, useMemo } from 'react';
import type { IAccountRepository } from '@/domain/repositories/IAccountRepository';
import type { IBrowserAuthService } from '@/domain/repositories/IAuthRepository';
import type { IBudgetRepository } from '@/domain/repositories/IBudgetRepository';
import type { ICalendarRepository } from '@/domain/repositories/ICalendarRepository';
import type { ICategoryRepository } from '@/domain/repositories/ICategoryRepository';
import type { IClientRepository } from '@/domain/repositories/IClientRepository';
import type { IDebtRepository } from '@/domain/repositories/IDebtRepository';
import type { IInvestmentRepository } from '@/domain/repositories/IInvestmentRepository';
import type { IProfileRepository } from '@/domain/repositories/IProfileRepository';
import type { IReportRepository } from '@/domain/repositories/IReportRepository';
import type { ISavingsGoalRepository } from '@/domain/repositories/ISavingsGoalRepository';
import type { ISearchRepository } from '@/domain/repositories/ISearchRepository';
import type { ISubscriptionRepository } from '@/domain/repositories/ISubscriptionRepository';
import type { ITransactionRepository } from '@/domain/repositories/ITransactionRepository';

/**
 * Lo que los componentes de cliente pueden usar. Presentation solo conoce
 * estas interfaces; la implementación concreta (Supabase) se ensambla en
 * src/app/_composition y se inyecta desde app/providers.tsx.
 */
export interface ClientServices {
  accounts: IAccountRepository;
  budgets: IBudgetRepository;
  calendar: ICalendarRepository;
  categories: ICategoryRepository;
  clients: IClientRepository;
  debts: IDebtRepository;
  investments: IInvestmentRepository;
  profile: IProfileRepository;
  reports: IReportRepository;
  savingsGoals: ISavingsGoalRepository;
  search: ISearchRepository;
  subscriptions: ISubscriptionRepository;
  transactions: ITransactionRepository;
  browserAuth: IBrowserAuthService;
}

type ServicesGetter = () => ClientServices;

const ServicesContext = createContext<ServicesGetter | null>(null);

/**
 * `create` se invoca de forma diferida (la primera vez que algo pide un
 * servicio, siempre en el navegador), no durante el render en servidor.
 */
export function ServicesProvider({
  create,
  children,
}: {
  create: () => ClientServices;
  children: React.ReactNode;
}) {
  const getter = useMemo<ServicesGetter>(() => {
    let cached: ClientServices | null = null;
    return () => (cached ??= create());
  }, [create]);

  return <ServicesContext.Provider value={getter}>{children}</ServicesContext.Provider>;
}

/** Devuelve una función que entrega los servicios; llámala dentro de queryFn o handlers. */
export function useServices(): ServicesGetter {
  const getter = useContext(ServicesContext);
  if (!getter) throw new Error('useServices debe usarse dentro de <ServicesProvider>.');
  return getter;
}
