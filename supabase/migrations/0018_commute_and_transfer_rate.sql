-- =============================================================================
-- 0018 · Calculadora de transporte y tasa real de cada envío entre monedas
--
-- 1. Un gasto recurrente de transporte puede calcularse por semana: días en bus
--    (costo por día) y días con otro medio, p. ej. bicicleta (costo por día),
--    con un tope opcional por ciclo. La app calcula y guarda "amount"; estas
--    columnas solo guardan los supuestos para poder editarlos.
-- 2. create_transfer registra la tasa real (recibido ÷ enviado) cuando las
--    monedas son distintas. Sin servicios externos.
-- =============================================================================

alter table public.subscriptions
  add column if not exists commute_work_days smallint
    check (commute_work_days is null or commute_work_days between 1 and 7),
  add column if not exists commute_bus_days smallint
    check (commute_bus_days is null or commute_bus_days between 0 and 7),
  add column if not exists commute_bus_day_cost numeric(14, 2)
    check (commute_bus_day_cost is null or commute_bus_day_cost >= 0),
  add column if not exists commute_alt_day_cost numeric(14, 2)
    check (commute_alt_day_cost is null or commute_alt_day_cost >= 0),
  add column if not exists amount_cap numeric(14, 2)
    check (amount_cap is null or amount_cap > 0);

alter table public.subscriptions drop constraint if exists subscriptions_commute_check;
alter table public.subscriptions add constraint subscriptions_commute_check check (
  (commute_work_days is null and commute_bus_days is null
    and commute_bus_day_cost is null and commute_alt_day_cost is null)
  or (commute_work_days is not null and commute_bus_days is not null
    and commute_bus_day_cost is not null and commute_alt_day_cost is not null
    and commute_bus_days <= commute_work_days)
);

-- ---------------------------------------------------------------------------
-- Misma firma que en 0017; solo se agrega el registro de la tasa real.
create or replace function public.create_transfer(
  p_from_account uuid,
  p_to_account uuid,
  p_amount_out numeric,
  p_amount_in numeric,
  p_date date,
  p_description text,
  p_notes text default null,
  p_idempotency_key uuid default null,
  p_fee_amount numeric default null
) returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_from_currency char(3);
  v_to_currency char(3);
  v_out_id uuid;
  v_in_id uuid;
begin
  if v_user is null then
    raise exception 'No autenticado';
  end if;
  if p_from_account = p_to_account then
    raise exception 'La cuenta de origen y la de destino deben ser distintas';
  end if;
  if p_amount_out is null or p_amount_out <= 0 or p_amount_in is null or p_amount_in <= 0 then
    raise exception 'Los montos deben ser mayores a 0';
  end if;
  if p_fee_amount is not null and p_fee_amount < 0 then
    raise exception 'La comisión no puede ser negativa';
  end if;

  if p_idempotency_key is not null then
    select id into v_out_id from public.transactions
      where user_id = v_user and idempotency_key = p_idempotency_key;
    if v_out_id is not null then
      return v_out_id;
    end if;
  end if;

  select currency into v_from_currency from public.accounts where id = p_from_account and user_id = v_user;
  select currency into v_to_currency from public.accounts where id = p_to_account and user_id = v_user;
  if v_from_currency is null or v_to_currency is null then
    raise exception 'Cuenta no encontrada';
  end if;
  if v_from_currency = v_to_currency and p_amount_out <> p_amount_in then
    raise exception 'En cuentas de la misma moneda el monto enviado y recibido debe coincidir';
  end if;

  insert into public.transactions
    (user_id, account_id, type, transfer_direction, amount, currency, description, notes, transaction_date, idempotency_key)
  values
    (v_user, p_from_account, 'transfer', 'out', p_amount_out, v_from_currency, p_description, p_notes, p_date, p_idempotency_key)
  returning id into v_out_id;

  insert into public.transactions
    (user_id, account_id, type, transfer_direction, amount, currency, description, notes, transaction_date, transfer_pair_id)
  values
    (v_user, p_to_account, 'transfer', 'in', p_amount_in, v_to_currency, p_description, p_notes, p_date, v_out_id)
  returning id into v_in_id;

  update public.transactions set transfer_pair_id = v_in_id where id = v_out_id;

  if coalesce(p_fee_amount, 0) > 0 then
    insert into public.transactions
      (user_id, account_id, type, amount, currency, description, notes, transaction_date)
    values
      (v_user, p_from_account, 'expense', p_fee_amount, v_from_currency, 'Comisión: ' || p_description, p_notes, p_date);
  end if;

  -- Envío entre monedas (p. ej. remesa CLP → COP): la tasa REAL de este envío
  -- (monto recibido ÷ monto enviado) pasa a ser la tasa vigente desde esa fecha.
  if v_from_currency <> v_to_currency then
    insert into public.exchange_rates (user_id, base_currency, quote_currency, rate, rate_date, source)
    values (v_user, v_from_currency, v_to_currency, round(p_amount_in / p_amount_out, 8), p_date,
            left('Envío real: ' || coalesce(p_description, 'transferencia'), 100))
    on conflict (user_id, base_currency, quote_currency, rate_date)
    do update set rate = excluded.rate, source = excluded.source, created_at = now();
  end if;

  return v_out_id;
end;
$$;
