-- Finance 2.0 · Bloque 4: ingresos esperados (nómina, remesas, primas),
-- ajustes de conciliación y datos para el plan de pago de deudas.
--
-- ADITIVA y compatible con la versión desplegada:
--   - solo agrega columnas con default o nullable, tablas nuevas, índices y
--     funciones; no elimina ni renombra nada; ninguna fila existente cambia;
--   - el código anterior ignora las columnas y tablas nuevas.

-- ---------------------------------------------------------------------------
-- AJUSTES DE CONCILIACIÓN
--
-- Un ajuste corrige el saldo de UNA cuenta para que coincida con el dinero
-- real (extracto, billetera, efectivo contado). Se guarda como una pierna
-- de transferencia SIN par (type = 'transfer', transfer_direction in/out):
--   · v_account_balances ya suma/resta las piernas de transferencia → el
--     saldo queda corregido;
--   · los ingresos, gastos, reportes, índice de salud y rachas solo miran
--     income/expense (y los ajustes se excluyen explícitamente de la
--     actividad) → el ajuste NO cuenta como ingreso ni como gasto.
-- No borra ni modifica los movimientos existentes.

alter table public.transactions
  add column if not exists is_adjustment boolean not null default false;

alter table public.transactions drop constraint if exists transactions_adjustment_shape_check;
alter table public.transactions
  add constraint transactions_adjustment_shape_check
  check (not is_adjustment or (type = 'transfer' and transfer_direction is not null and transfer_pair_id is null));

-- Ajusta el saldo de una cuenta al valor real y deja la conciliación
-- registrada, de forma atómica. SECURITY INVOKER: aplica RLS.
-- Devuelve la diferencia aplicada (0 = ya coincidía, no se crea movimiento).
create or replace function public.adjust_account_balance(
  p_account_id uuid,
  p_actual_balance numeric,
  p_date date,
  p_notes text default null
) returns numeric
language plpgsql
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_currency char(3);
  v_computed numeric;
  v_diff numeric;
begin
  if v_user is null then
    raise exception 'No autenticado';
  end if;
  if p_actual_balance is null then
    raise exception 'Indica el saldo real';
  end if;

  select currency into v_currency from public.accounts where id = p_account_id and user_id = v_user;
  if v_currency is null then
    raise exception 'Cuenta no encontrada';
  end if;

  select current_balance into v_computed from public.v_account_balances where account_id = p_account_id;
  v_computed := coalesce(v_computed, 0);
  v_diff := round(p_actual_balance - v_computed, 2);

  if v_diff <> 0 then
    insert into public.transactions
      (user_id, account_id, type, transfer_direction, is_adjustment, amount, currency, description, notes, transaction_date)
    values (
      v_user, p_account_id, 'transfer',
      case when v_diff > 0 then 'in' else 'out' end,
      true, abs(v_diff), v_currency, 'Ajuste de conciliación',
      coalesce(p_notes, 'Saldo calculado ' || v_computed::text || ' → saldo real ' || p_actual_balance::text),
      p_date
    );
  end if;

  -- Tras el ajuste, el saldo calculado coincide con el real.
  insert into public.account_reconciliations
    (user_id, account_id, reconciled_on, statement_balance, computed_balance, notes)
  values (
    v_user, p_account_id, p_date, p_actual_balance, p_actual_balance,
    case when v_diff = 0 then p_notes
         else concat_ws(' · ', p_notes, 'Ajuste aplicado: ' || v_diff::text) end
  );

  return v_diff;
end;
$$;

-- ---------------------------------------------------------------------------
-- INGRESOS ESPERADOS
--
-- Ingresos fijos y esperados (no son gastos): sueldo con descuentos de ley,
-- ingresos mensuales, remesas entre cuentas propias y pagos únicos como la
-- prima de servicios. Son una PROYECCIÓN: el dinero solo entra a una cuenta
-- cuando el usuario confirma lo que recibió (record_income_receipt).

create table if not exists public.income_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  kind text not null default 'other'
    check (kind in ('salary', 'remittance', 'bonus', 'other')),
  -- Cuenta donde entra el dinero.
  account_id uuid references public.accounts (id) on delete set null,
  -- Solo remesas: cuenta propia de la que sale el dinero.
  source_account_id uuid references public.accounts (id) on delete set null,
  -- Moneda de `amount` (en remesas, la moneda de origen).
  currency char(3) not null default 'COP',
  -- Neto esperado (other/bonus) o monto enviado (remesa). NULL = por confirmar.
  amount numeric(14, 2) check (amount is null or amount > 0),
  schedule text not null default 'monthly' check (schedule in ('monthly', 'semimonthly', 'once')),
  -- monthly: día del mes; semimonthly: el segundo pago (el primero es el 15).
  pay_day smallint check (pay_day is null or pay_day between 1 and 31),
  -- once: fecha esperada o fecha límite legal (p. ej. prima: 20 de diciembre).
  expected_date date,
  -- Nómina (kind = salary)
  gross_salary numeric(14, 2) check (gross_salary is null or gross_salary > 0),
  health_pct numeric(5, 2) not null default 4 check (health_pct between 0 and 100),
  pension_pct numeric(5, 2) not null default 4 check (pension_pct between 0 and 100),
  transport_allowance boolean not null default false,
  -- Valor del auxilio si difiere del legal del año (NULL = usar el del año).
  transport_allowance_override numeric(14, 2)
    check (transport_allowance_override is null or transport_allowance_override >= 0),
  employment_start date,
  contract_type text not null default 'unknown' check (contract_type in ('labor', 'services', 'unknown')),
  integral_salary boolean not null default false,
  -- Solo remesas: comisión estimada en la moneda de origen (se registra como gasto aparte).
  fee_amount numeric(14, 2) check (fee_amount is null or fee_amount >= 0),
  status text not null default 'active'
    check (status in ('active', 'pending_confirmation', 'received', 'paused', 'cancelled')),
  amount_is_estimate boolean not null default false,
  received_transaction_id uuid references public.transactions (id) on delete set null,
  received_at date,
  notes text check (notes is null or length(notes) <= 1000),
  import_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (schedule <> 'once' or expected_date is not null),
  check (schedule = 'once' or pay_day is not null),
  check (kind <> 'salary' or gross_salary is not null),
  check (kind <> 'remittance' or (source_account_id is not null and account_id is not null))
);

create trigger income_sources_set_updated_at
  before update on public.income_sources
  for each row execute function public.set_updated_at();

alter table public.income_sources enable row level security;
create policy "select_own_income_sources" on public.income_sources for select using (auth.uid() = user_id);
create policy "insert_own_income_sources" on public.income_sources for insert
  with check (
    auth.uid() = user_id
    and (account_id is null or exists (select 1 from public.accounts a where a.id = account_id and a.user_id = auth.uid()))
    and (source_account_id is null or exists (select 1 from public.accounts a where a.id = source_account_id and a.user_id = auth.uid()))
  );
create policy "update_own_income_sources" on public.income_sources for update
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and (account_id is null or exists (select 1 from public.accounts a where a.id = account_id and a.user_id = auth.uid()))
    and (source_account_id is null or exists (select 1 from public.accounts a where a.id = source_account_id and a.user_id = auth.uid()))
  );
create policy "delete_own_income_sources" on public.income_sources for delete using (auth.uid() = user_id);

create index if not exists idx_income_sources_user on public.income_sources (user_id, status);
create unique index if not exists uq_income_sources_import_ref
  on public.income_sources (user_id, import_ref) where import_ref is not null;

-- Movimiento enlazado a un ingreso esperado (historial de lo recibido).
alter table public.transactions
  add column if not exists income_source_id uuid references public.income_sources (id) on delete set null;
create index if not exists idx_transactions_income_source
  on public.transactions (income_source_id) where income_source_id is not null;

-- Registra lo que REALMENTE se recibió de un ingreso esperado: crea el
-- ingreso en la cuenta y, si era un pago único (prima), lo marca recibido.
-- Idempotente por p_idempotency_key. SECURITY INVOKER: aplica RLS.
create or replace function public.record_income_receipt(
  p_income_id uuid,
  p_amount numeric,
  p_date date,
  p_account_id uuid default null,
  p_notes text default null,
  p_idempotency_key uuid default null
) returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_income record;
  v_account uuid;
  v_currency char(3);
  v_tx uuid;
begin
  if v_user is null then
    raise exception 'No autenticado';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'El monto debe ser mayor a 0';
  end if;

  if p_idempotency_key is not null then
    select id into v_tx from public.transactions where user_id = v_user and idempotency_key = p_idempotency_key;
    if v_tx is not null then
      return v_tx;
    end if;
  end if;

  select id, name, kind, account_id, schedule, status into v_income
    from public.income_sources where id = p_income_id and user_id = v_user;
  if v_income.id is null then
    raise exception 'Ingreso no encontrado';
  end if;
  if v_income.kind = 'remittance' then
    raise exception 'Una remesa se registra como transferencia entre cuentas';
  end if;
  if v_income.status in ('received', 'cancelled') then
    raise exception 'Este ingreso ya está cerrado';
  end if;

  v_account := coalesce(p_account_id, v_income.account_id);
  select currency into v_currency from public.accounts where id = v_account and user_id = v_user;
  if v_currency is null then
    raise exception 'Indica la cuenta donde entró el dinero';
  end if;

  insert into public.transactions
    (user_id, account_id, type, amount, currency, description, notes, transaction_date, income_source_id, idempotency_key)
  values
    (v_user, v_account, 'income', p_amount, v_currency, v_income.name, p_notes, p_date, p_income_id, p_idempotency_key)
  returning id into v_tx;

  if v_income.schedule = 'once' then
    update public.income_sources
       set status = 'received', received_transaction_id = v_tx, received_at = p_date, amount = p_amount,
           amount_is_estimate = false
     where id = p_income_id;
  end if;

  return v_tx;
end;
$$;

-- ---------------------------------------------------------------------------
-- PLAN DE PAGO DE DEUDAS

-- Grupo del plan (NULL = se deduce de los datos de la deuda):
--   overdue    vencida
--   essential  servicio esencial (luz, celular, arriendo atrasado…)
--   interest   con interés
--   demanding  obligación con un tercero que ya exige el pago
--   family     familiar o amigo, cuota flexible
--   other      resto
alter table public.debts add column if not exists plan_group text
  check (plan_group is null or plan_group in ('overdue', 'essential', 'interest', 'demanding', 'family', 'other'));

-- Orden de prioridad de los grupos elegido por el usuario (NULL = orden por defecto).
alter table public.profiles add column if not exists debt_plan_order text[];

-- ---------------------------------------------------------------------------
-- TRANSFERENCIAS CON COMISIÓN (p. ej. remesa Chile → Colombia)
--
-- Misma función que en 0013 más p_fee_amount: la comisión se registra como
-- GASTO aparte en la cuenta de origen, en la misma transacción SQL. Se
-- elimina la firma anterior para que PostgREST no tenga dos candidatas; las
-- llamadas sin comisión (código desplegado) siguen funcionando igual.

drop function if exists public.create_transfer(uuid, uuid, numeric, numeric, date, text, text, uuid);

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

  return v_out_id;
end;
$$;
