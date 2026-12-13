import type { IIncomeRepository } from '@/domain/repositories/IIncomeRepository';
import type { IncomeStatus } from '@/domain/finance/snapshot';
import {
  incomeReceiptSchema,
  incomeSourceSchema,
  type IncomeReceiptDto,
  type IncomeSourceDto,
} from '@/application/dto/income';

/** Crea o actualiza un ingreso esperado (sueldo, remesa, prima, otro). */
export class SaveIncomeSource {
  constructor(private readonly repo: IIncomeRepository) {}

  async execute(userId: string, raw: IncomeSourceDto, id?: string): Promise<void> {
    const input = incomeSourceSchema.parse(raw);
    if (id) await this.repo.update(userId, id, input);
    else await this.repo.create(userId, input);
  }
}

export class SetIncomeStatus {
  constructor(private readonly repo: IIncomeRepository) {}

  execute(userId: string, id: string, status: IncomeStatus): Promise<void> {
    return this.repo.setStatus(userId, id, status);
  }
}

export class DeleteIncomeSource {
  constructor(private readonly repo: IIncomeRepository) {}

  execute(userId: string, id: string): Promise<void> {
    return this.repo.delete(userId, id);
  }
}

/**
 * Registra lo que REALMENTE se recibió (el valor lo digita el usuario). Un
 * pago único pendiente (prima) solo se vuelve ingreso aquí.
 */
export class RecordIncomeReceipt {
  constructor(private readonly repo: IIncomeRepository) {}

  execute(raw: IncomeReceiptDto): Promise<string> {
    return this.repo.recordReceipt(incomeReceiptSchema.parse(raw));
  }
}
