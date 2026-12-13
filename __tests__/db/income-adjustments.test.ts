// @vitest-environment node
/**
 * Migración 0017 sobre Postgres real (PGlite): ajustes de conciliación que no
 * cuentan como ingreso/gasto, ingresos esperados confirmados por el usuario,
 * transferencias con comisión y aislamiento RLS. Datos ficticios.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb, createUser } from './harness';

const ME = '00000000-0000-4000-8000-0000000000d1';
const OTHER = '00000000-0000-4000-8000-0000000000d2';

type Row = Record<string, unknown>;

describe('0017: ajustes, ingresos esperados y transferencias con comisión', () => {
  let db: PGlite;
  let wallet: string;
  let foreign: string;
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
          `insert into accounts (user_id, name, type, currency, initial_balance) values ($1, 'Billetera', 'digital_wallet', 'COP', 1000) returning id`,
          [ME]
        )
      )[0].id;
      foreign = (
        await q<{ id: string }>(
          `insert into accounts (user_id, name, type, currency, initial_balance) values ($1, 'Cuenta CL', 'bank', 'CLP', 5000) returning id`,
          [ME]
        )
      )[0].id;
      // Pagos registrados sin el ingreso que los financió → saldo negativo.
      await q(
        `insert into transactions (user_id, account_id, type, amount, currency, description) values ($1, $2, 'expense', 3000, 'COP', 'Pago')`,
        [ME, wallet]
      );
    });
  });

  it('el ajuste lleva el saldo al real sin crear ingresos ni gastos y sin borrar movimientos', async () => {
    await asUser(db, ME, async () => {
      expect(await balance(wallet)).toBe(-2000);
      const diff = await q<{ d: string }>(`select adjust_account_balance($1, 500, current_date, null) d`, [
        wallet,
      ]);
      expect(Number(diff[0].d)).toBe(2500);
      expect(await balance(wallet)).toBe(500);

      const summary = await q<{ total_income: string; total_expense: string }>(
        `select total_income, total_expense from v_monthly_summary_by_currency where currency = 'COP'`
      );
      expect(Number(summary[0].total_income)).toBe(0);
      expect(Number(summary[0].total_expense)).toBe(3000);

      const adj = await q<{ n: number }>(
        `select count(*)::int n from transactions where is_adjustment and type = 'transfer' and transfer_direction = 'in'`
      );
      expect(adj[0].n).toBe(1);
      const expenses = await q<{ n: number }>(
        `select count(*)::int n from transactions where type = 'expense'`
      );
      expect(expenses[0].n).toBe(1);

      const rec = await q<{ statement_balance: string; computed_balance: string }>(
        `select statement_balance, computed_balance from account_reconciliations where account_id = $1`,
        [wallet]
      );
      expect(Number(rec[0].statement_balance)).toBe(500);
      expect(Number(rec[0].computed_balance)).toBe(500);

      // Saldo ya correcto: no crea movimiento.
      const zero = await q<{ d: string }>(`select adjust_account_balance($1, 500, current_date, null) d`, [
        wallet,
      ]);
      expect(Number(zero[0].d)).toBe(0);
      const adj2 = await q<{ n: number }>(`select count(*)::int n from transactions where is_adjustment`);
      expect(adj2[0].n).toBe(1);
    });
  });

  it('un ajuste no puede tener forma de ingreso/gasto ni de transferencia con par', async () => {
    await asUser(db, ME, async () => {
      await expect(
        q(
          `insert into transactions (user_id, account_id, type, is_adjustment, amount, currency, description) values ($1, $2, 'income', true, 10, 'COP', 'x')`,
          [ME, wallet]
        )
      ).rejects.toThrow();
    });
  });

  it('un pago único pendiente solo se vuelve ingreso cuando el usuario lo confirma', async () => {
    await asUser(db, ME, async () => {
      const inc = (
        await q<{ id: string }>(
          `insert into income_sources (user_id, name, kind, account_id, currency, amount, schedule, expected_date, status, amount_is_estimate)
           values ($1, 'Prima', 'bonus', $2, 'COP', 900, 'once', current_date + 7, 'pending_confirmation', true) returning id`,
          [ME, wallet]
        )
      )[0].id;
      expect(await balance(wallet)).toBe(500);

      const key = '00000000-0000-4000-8000-00000000f001';
      await q(`select record_income_receipt($1, 850, current_date, null, null, $2)`, [inc, key]);
      await q(`select record_income_receipt($1, 850, current_date, null, null, $2)`, [inc, key]); // doble clic
      expect(await balance(wallet)).toBe(1350);

      const row = await q<{ status: string; amount: string; amount_is_estimate: boolean }>(
        `select status, amount, amount_is_estimate from income_sources where id = $1`,
        [inc]
      );
      expect(row[0]).toMatchObject({ status: 'received', amount_is_estimate: false });
      expect(Number(row[0].amount)).toBe(850);
      await expect(q(`select record_income_receipt($1, 10, current_date)`, [inc])).rejects.toThrow(/cerrado/);
    });
  });

  it('una transferencia con comisión registra la comisión como gasto aparte en el origen', async () => {
    await asUser(db, ME, async () => {
      await q(
        `select create_transfer($1, $2, 1000, 3300, current_date, 'Remesa', null, '00000000-0000-4000-8000-00000000f002', 15)`,
        [foreign, wallet]
      );
      expect(await balance(foreign)).toBe(5000 - 1000 - 15);
      expect(await balance(wallet)).toBe(1350 + 3300);
      const fee = await q<{ amount: string; currency: string }>(
        `select amount, currency from transactions where type = 'expense' and description like 'Comisión:%'`
      );
      expect(Number(fee[0].amount)).toBe(15);
      expect(fee[0].currency).toBe('CLP');
      // Sin comisión sigue funcionando como antes (llamada del código desplegado).
      await q(`select create_transfer($1, $2, 100, 330, current_date, 'Sin comisión')`, [foreign, wallet]);
    });
  });

  it('RLS: otro usuario no ve ni ajusta lo ajeno', async () => {
    await asUser(db, OTHER, async () => {
      expect((await db.query(`select * from income_sources`)).rows).toHaveLength(0);
      await expect(q(`select adjust_account_balance($1, 0, current_date)`, [wallet])).rejects.toThrow(
        /Cuenta no encontrada/
      );
      await expect(
        q(
          `insert into income_sources (user_id, name, kind, account_id, currency, amount, schedule, pay_day) values ($1, 'x', 'other', $2, 'COP', 1, 'monthly', 1)`,
          [OTHER, wallet]
        )
      ).rejects.toThrow();
    });
  });
});
