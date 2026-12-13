import type { Account, AccountType } from '@/domain/entities/Account';

export interface AccountInput {
  name: string;
  type: AccountType;
  institution?: string | null;
  currency: string;
  initialBalance: number;
  color: string;
  icon: string;
}

export interface AccountBalance {
  name: string;
  currency: string;
  balance: number;
}

export interface BalanceAdjustmentInput {
  accountId: string;
  /** Saldo real (extracto, billetera, efectivo contado). */
  actualBalance: number;
  date: string;
  notes: string | null;
}

export interface IAccountRepository {
  list(userId: string): Promise<Account[]>;
  create(userId: string, input: AccountInput): Promise<Account>;
  update(userId: string, id: string, input: AccountInput): Promise<Account>;
  setArchived(userId: string, id: string, archived: boolean): Promise<void>;
  /** Borrado físico — la FK de transactions.account_id es ON DELETE CASCADE, así que esto borra también sus transacciones. */
  delete(userId: string, id: string): Promise<void>;
  countTransactions(userId: string, id: string): Promise<number>;
  /** Saldo calculado actual de una cuenta propia (null si no existe). */
  getBalance(userId: string, id: string): Promise<AccountBalance | null>;
  /**
   * Ajuste de conciliación: lleva el saldo al valor real con un movimiento que
   * NO es ingreso ni gasto, y registra la conciliación. Devuelve la diferencia aplicada.
   */
  adjustBalance(input: BalanceAdjustmentInput): Promise<number>;
}
