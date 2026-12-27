/**
 * Transporte al trabajo calculado por semana: días en bus (o carro + bus) y
 * días con otro medio más barato (p. ej. bicicleta hasta la estación), con un
 * tope opcional por ciclo de cobro. Funciones puras.
 */
import type { BillingCycle } from './snapshot';

export interface CommutePlan {
  /** Días que se va al trabajo por semana (1–7). */
  workDaysPerWeek: number;
  /** De esos, cuántos en bus (0–workDaysPerWeek). */
  busDaysPerWeek: number;
  /** Costo de un día en bus, ida y vuelta. */
  busDayCost: number;
  /** Costo de un día con el otro medio (bici + tramo en bus, por ejemplo). */
  altDayCost: number;
  /** Tope del gasto por ciclo. null = sin tope. */
  cap: number | null;
}

/** Semanas que cubre cada ciclo de cobro. */
const WEEKS_PER_CYCLE: Record<BillingCycle, number> = {
  weekly: 1,
  biweekly: 2,
  monthly: 52 / 12,
  bimonthly: 52 / 6,
  quarterly: 13,
  yearly: 52,
};

export function commuteWeeklyCost(p: CommutePlan): number {
  const bus = Math.min(Math.max(p.busDaysPerWeek, 0), p.workDaysPerWeek);
  return bus * p.busDayCost + (p.workDaysPerWeek - bus) * p.altDayCost;
}

export interface CommuteAmount {
  /** Lo que se aparta por ciclo (con el tope aplicado). */
  amount: number;
  /** Sin tope. */
  uncapped: number;
  weekly: number;
  capped: boolean;
}

export function commuteCycleAmount(p: CommutePlan, cycle: BillingCycle): CommuteAmount {
  const weekly = commuteWeeklyCost(p);
  const uncapped = Math.round(weekly * WEEKS_PER_CYCLE[cycle]);
  const capped = p.cap !== null && uncapped > p.cap;
  return { amount: capped ? p.cap! : uncapped, uncapped, weekly, capped };
}
