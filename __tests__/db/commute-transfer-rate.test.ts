// @vitest-environment node
/**
 * Migración 0018 sobre Postgres real (PGlite): calculadora de transporte en
 * recurrentes y tasa real registrada en cada transferencia entre monedas.
 * Datos ficticios.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb, createUser } from './harness';

const ME = '00000000-0000-4000-8000-0000000000e1';

type Row = Record<string, unknown>;

describe('0018: transporte por días y tasa real de cada envío', () => {
  let db: PGlite;
  let cop: string;
  let clp: string;
  const q = async <T = Row>(sql: string, params: unknown[] = []) =>
    (await db.query<T>(sql, params)).rows as [T, ...T[]];

  beforeAll(async () => {
    db = await createTestDb();
    await createUser(db, ME);
    await asUser(db, ME, async () => {
      cop = (
        await q<{ id: string }>(
          `insert into accounts (user_id, name, type, currency) values ($1, 'Billetera', 'digital_wallet', 'COP') returning id`,
          [ME]
        )
      )[0].id;
      clp = (
        await q<{ id: string }>(
          `insert into accounts (user_id, name, type, currency, initial_balance) values ($1, 'Cuenta CL', 'bank', 'CLP', 10000) returning id`,
          [ME]
        )
      )[0].id;
    });
  });

  it('cada envío entre monedas guarda su tasa real (recibido ÷ enviado) y la recalcula', async () => {
    await asUser(db, ME, async () => {
      await q(`select create_transfer($1, $2, 1000, 3300, '2026-12-05', 'Remesa')`, [clp, cop]);
      await q(`select create_transfer($1, $2, 1000, 3250, '2027-01-05', 'Remesa')`, [clp, cop]);
      const rates = await q<{ rate: string; rate_date: string; source: string }>(
        `select rate, rate_date::text, source from exchange_rates where base_currency = 'CLP' and quote_currency = 'COP' order by rate_date`
      );
      expect(rates.map((r) => [Number(r.rate), r.rate_date])).toEqual([
        [3.3, '2026-12-05'],
        [3.25, '2027-01-05'],
      ]);
      expect(rates[0].source).toMatch(/^Envío real/);
      // Mismo día: se reemplaza, no se duplica.
      await q(`select create_transfer($1, $2, 1000, 3200, '2027-01-05', 'Remesa 2')`, [clp, cop]);
      const same = await q<{ rate: string }>(
        `select rate from exchange_rates where rate_date = '2027-01-05'`
      );
      expect(same.map((r) => Number(r.rate))).toEqual([3.2]);
    });
  });

  it('las transferencias en la misma moneda no tocan las tasas', async () => {
    await asUser(db, ME, async () => {
      const other = (
        await q<{ id: string }>(
          `insert into accounts (user_id, name, type, currency) values ($1, 'Otra', 'cash', 'COP') returning id`,
          [ME]
        )
      )[0].id;
      const before = (await q<{ n: number }>(`select count(*)::int n from exchange_rates`))[0].n;
      await q(`select create_transfer($1, $2, 100, 100, '2027-01-06', 'Entre mis cuentas')`, [cop, other]);
      expect((await q<{ n: number }>(`select count(*)::int n from exchange_rates`))[0].n).toBe(before);
    });
  });

  it('el transporte por días exige datos completos y coherentes', async () => {
    await asUser(db, ME, async () => {
      const ok = await q<{ id: string }>(
        `insert into subscriptions (user_id, name, kind, amount, currency, billing_cycle, next_billing_date,
           commute_work_days, commute_bus_days, commute_bus_day_cost, commute_alt_day_cost, amount_cap)
         values ($1, 'Transporte', 'transport', 64000, 'COP', 'biweekly', '2027-01-15', 5, 2, 10000, 4000, 90000) returning id`,
        [ME]
      );
      expect(ok).toHaveLength(1);
      await expect(
        q(
          `insert into subscriptions (user_id, name, kind, amount, currency, billing_cycle, next_billing_date,
             commute_work_days, commute_bus_days, commute_bus_day_cost, commute_alt_day_cost)
           values ($1, 'Malo', 'transport', 1, 'COP', 'weekly', '2027-01-15', 3, 5, 1, 1)`,
          [ME]
        )
      ).rejects.toThrow(/subscriptions_commute_check/);
      await expect(
        q(
          `insert into subscriptions (user_id, name, kind, amount, currency, billing_cycle, next_billing_date, commute_work_days)
           values ($1, 'Incompleto', 'transport', 1, 'COP', 'weekly', '2027-01-15', 5)`,
          [ME]
        )
      ).rejects.toThrow(/subscriptions_commute_check/);
    });
  });
});
