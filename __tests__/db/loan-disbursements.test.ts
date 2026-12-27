// @vitest-environment node
/**
 * Migración 0019 sobre Postgres real (PGlite): préstamo por recibir. Al
 * registrarlo, sube el saldo de la cuenta como pierna de transferencia de
 * entrada (no es ingreso) enlazada a la deuda. Datos ficticios.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb, createUser } from './harness';

const ME = '00000000-0000-4000-8000-0000000000f1';
const OTHER = '00000000-0000-4000-8000-0000000000f2';

type Row = Record<string, unknown>;

describe('0019: préstamos por recibir', () => {
  let db: PGlite;
  let wallet: string;
  let foreign: string;
  let loan: string;
  const q = async <T = Row>(sql: string, params: unknown[] = []) =>
    (await db.query<T>(sql, params)).rows as [T, ...T[]];
  const balance = async (id: string) =>
    Number(
      (
        await q<{ b: string }>(`select current_balance b from v_account_balances where account_id = $1`, [id])
      )[0].b
    );

  beforeAll(async () => {
    db = await createTestDb();
    await createUser(db, ME);
    await createUser(db, OTHER);
    await asUser(db, ME, async () => {
      wallet = (
        await q<{ id: string }>(
          `insert into accounts (user_id, name, type, currency, initial_balance) values ($1, 'Billetera', 'digital_wallet', 'COP', 100) returning id`,
          [ME]
        )
      )[0].id;
      foreign = (
        await q<{ id: string }>(
          `insert into accounts (user_id, name, type, currency) values ($1, 'Cuenta CL', 'bank', 'CLP') returning id`,
          [ME]
        )
      )[0].id;
      loan = (
        await q<{ id: string }>(
          `insert into debts (user_id, creditor_name, direction, kind, currency, principal_amount, start_date,
             due_date, disbursement_amount, disbursement_expected_date, disbursement_status)
           values ($1, 'Prestamista', 'i_owe', 'personal_loan', 'COP', 1200, '2026-12-01', '2027-01-30', 1000, '2026-12-30', 'pending')
           returning id`,
          [ME]
        )
      )[0].id;
    });
  });

  it('exige que monto y estado vayan juntos', async () => {
    await asUser(db, ME, async () => {
      await expect(
        q(
          `insert into debts (user_id, creditor_name, direction, currency, principal_amount, start_date, disbursement_status)
           values ($1, 'Malo', 'i_owe', 'COP', 10, '2026-12-01', 'pending')`,
          [ME]
        )
      ).rejects.toThrow(/debts_disbursement_check/);
    });
  });

  it('valida la moneda de la cuenta y el dueño', async () => {
    await asUser(db, ME, async () => {
      await expect(
        q(`select record_loan_received($1, $2, 1000, '2026-12-30')`, [loan, foreign])
      ).rejects.toThrow(/moneda del préstamo/);
    });
    await asUser(db, OTHER, async () => {
      await expect(
        q(`select record_loan_received($1, $2, 1000, '2026-12-30')`, [loan, wallet])
      ).rejects.toThrow(/Deuda no encontrada/);
    });
  });

  it('al llegar sube el saldo, no es ingreso y queda enlazado; repetir no duplica', async () => {
    await asUser(db, ME, async () => {
      expect(await balance(wallet)).toBe(100);
      const tx = (
        await q<{ id: string }>(`select record_loan_received($1, $2, 1000, '2026-12-30') id`, [loan, wallet])
      )[0].id;
      expect(await balance(wallet)).toBe(1100);
      const row = await q<Row>(
        `select type, transfer_direction, is_loan_proceeds, is_adjustment, debt_id from transactions where id = $1`,
        [tx]
      );
      expect(row[0]).toEqual({
        type: 'transfer',
        transfer_direction: 'in',
        is_loan_proceeds: true,
        is_adjustment: false,
        debt_id: loan,
      });
      expect(
        (await q<{ n: number }>(`select count(*)::int n from transactions where type = 'income'`))[0].n
      ).toBe(0);
      const debt = await q<Row>(
        `select disbursement_status, disbursement_transaction_id, disbursement_account_id from debts where id = $1`,
        [loan]
      );
      expect(debt[0]).toEqual({
        disbursement_status: 'received',
        disbursement_transaction_id: tx,
        disbursement_account_id: wallet,
      });
      const again = (
        await q<{ id: string }>(`select record_loan_received($1, $2, 1000, '2026-12-30') id`, [loan, wallet])
      )[0].id;
      expect(again).toBe(tx);
      expect(await balance(wallet)).toBe(1100);
      // Lo que se debe es lo pactado (1.200), no lo recibido.
      expect(
        Number(
          (
            await q<{ r: string }>(`select remaining_balance r from v_debt_balance where debt_id = $1`, [
              loan,
            ])
          )[0].r
        )
      ).toBe(1200);
    });
  });

  it('la forma de un préstamo recibido es solo una entrada sin pareja', async () => {
    await asUser(db, ME, async () => {
      await expect(
        q(
          `insert into transactions (user_id, account_id, type, amount, currency, description, is_loan_proceeds)
           values ($1, $2, 'income', 5, 'COP', 'x', true)`,
          [ME, wallet]
        )
      ).rejects.toThrow(/transactions_loan_proceeds_shape_check/);
    });
  });
});
