import type { IncomeKind, IncomeSchedule, IncomeStatus } from '@/domain/finance/snapshot';

export interface IncomeSourceInput {
  name: string;
  kind: IncomeKind;
  accountId: string | null;
  sourceAccountId: string | null;
  currency: string;
  amount: number | null;
  schedule: IncomeSchedule;
  payDay: number | null;
  expectedDate: string | null;
  grossSalary: number | null;
  healthPct: number;
  pensionPct: number;
  transportAllowance: boolean;
  transportAllowanceOverride: number | null;
  employmentStart: string | null;
  contractType: 'labor' | 'services' | 'unknown';
  integralSalary: boolean;
  feeAmount: number | null;
  status: IncomeStatus;
  amountIsEstimate: boolean;
  notes: string | null;
}

export interface IncomeReceiptInput {
  incomeId: string;
  amount: number;
  date: string;
  accountId: string | null;
  notes: string | null;
  idempotencyKey: string | null;
}

/** Ingresos esperados (proyección). Lo recibido se registra como movimiento con recordReceipt. */
export interface IIncomeRepository {
  create(userId: string, input: IncomeSourceInput): Promise<void>;
  update(userId: string, id: string, input: IncomeSourceInput): Promise<void>;
  setStatus(userId: string, id: string, status: IncomeStatus): Promise<void>;
  delete(userId: string, id: string): Promise<void>;
  /** Crea el ingreso en la cuenta (atómico e idempotente). Devuelve el id del movimiento. */
  recordReceipt(input: IncomeReceiptInput): Promise<string>;
}
