import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/shared/types/database';
import type { IncomeStatus } from '@/domain/finance/snapshot';
import type {
  IIncomeRepository,
  IncomeReceiptInput,
  IncomeSourceInput,
} from '@/domain/repositories/IIncomeRepository';
import { friendlyDbError } from '../mappers';

type Insert = Database['public']['Tables']['income_sources']['Insert'];

function toRow(input: IncomeSourceInput): Omit<Insert, 'user_id'> {
  const salary = input.kind === 'salary';
  return {
    name: input.name,
    kind: input.kind,
    account_id: input.accountId,
    source_account_id: input.kind === 'remittance' ? input.sourceAccountId : null,
    currency: input.currency,
    amount: input.amount,
    schedule: input.schedule,
    pay_day: input.schedule === 'once' ? null : input.payDay,
    expected_date: input.schedule === 'once' ? input.expectedDate : null,
    gross_salary: salary ? input.grossSalary : null,
    health_pct: input.healthPct,
    pension_pct: input.pensionPct,
    transport_allowance: salary && input.transportAllowance,
    transport_allowance_override: salary ? input.transportAllowanceOverride : null,
    employment_start: salary ? input.employmentStart : null,
    contract_type: input.contractType,
    integral_salary: input.integralSalary,
    fee_amount: input.kind === 'remittance' ? input.feeAmount : null,
    status: input.status,
    amount_is_estimate: input.amountIsEstimate,
    notes: input.notes,
  };
}

export class SupabaseIncomeRepository implements IIncomeRepository {
  constructor(private readonly client: SupabaseClient<Database>) {}

  async create(userId: string, input: IncomeSourceInput): Promise<void> {
    const { error } = await this.client.from('income_sources').insert({ ...toRow(input), user_id: userId });
    if (error) throw new Error(friendlyDbError(error.message, 'No se pudo guardar el ingreso.'));
  }

  async update(userId: string, id: string, input: IncomeSourceInput): Promise<void> {
    const { error } = await this.client
      .from('income_sources')
      .update(toRow(input))
      .eq('id', id)
      .eq('user_id', userId);
    if (error) throw new Error(friendlyDbError(error.message, 'No se pudo actualizar el ingreso.'));
  }

  async setStatus(userId: string, id: string, status: IncomeStatus): Promise<void> {
    const { error } = await this.client
      .from('income_sources')
      .update({ status })
      .eq('id', id)
      .eq('user_id', userId);
    if (error) throw new Error(friendlyDbError(error.message, 'No se pudo actualizar el ingreso.'));
  }

  async delete(userId: string, id: string): Promise<void> {
    const { error } = await this.client.from('income_sources').delete().eq('id', id).eq('user_id', userId);
    if (error) throw new Error(friendlyDbError(error.message, 'No se pudo eliminar el ingreso.'));
  }

  async recordReceipt(input: IncomeReceiptInput): Promise<string> {
    const { data, error } = await this.client.rpc('record_income_receipt', {
      p_income_id: input.incomeId,
      p_amount: input.amount,
      p_date: input.date,
      p_account_id: input.accountId,
      p_notes: input.notes,
      p_idempotency_key: input.idempotencyKey,
    });
    if (error) throw new Error(friendlyDbError(error.message, 'No se pudo registrar el ingreso.'));
    return data;
  }
}
