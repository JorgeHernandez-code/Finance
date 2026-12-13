import type { Profile, ProfileTheme } from '@/domain/entities/Profile';
import type { DebtPlanGroup } from '@/domain/finance/snapshot';

export interface ProfileInput {
  fullName: string | null;
  defaultCurrency: string;
  locale: string;
  theme: ProfileTheme;
}

export interface IProfileRepository {
  getProfile(userId: string): Promise<Profile>;
  updateProfile(userId: string, input: ProfileInput): Promise<Profile>;
  /** Orden de prioridad de los grupos del plan de pago de deudas. */
  setDebtPlanOrder(userId: string, order: DebtPlanGroup[]): Promise<void>;
}
