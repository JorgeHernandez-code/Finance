import type { IDebtRepository } from '@/domain/repositories/IDebtRepository';
import { loanReceivedSchema, type LoanReceivedDto } from '@/application/dto/debt';

/**
 * Registra que llegó el dinero de un préstamo por recibir. Sube el saldo de la
 * cuenta pero no es ingreso: no cuenta en reportes, racha ni salud financiera.
 */
export class RecordLoanReceived {
  constructor(private readonly debtRepository: IDebtRepository) {}

  async execute(userId: string, rawInput: LoanReceivedDto): Promise<void> {
    const { debtId, ...input } = loanReceivedSchema.parse(rawInput);
    await this.debtRepository.recordLoanReceived(userId, debtId, input);
  }
}
