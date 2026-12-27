-- =============================================================================
-- 0019 · Préstamos por recibir
--
-- Una deuda puede nacer de un préstamo que todavía no ha llegado. Mientras
-- está "por recibir" (disbursement_status = 'pending') la app no la suma a lo
-- que debes y la cuenta no cambia. Cuando llega, record_loan_received()
-- registra el dinero recibido como una pierna de transferencia de entrada
-- (is_loan_proceeds) enlazada a la deuda:
--   · v_account_balances la suma → el saldo de la cuenta sube;
--   · NO es ingreso: reportes, salud financiera y rachas solo miran
--     income/expense, y la app excluye estas piernas de la actividad.
-- Aditiva: no cambia filas existentes.
-- =============================================================================

alter table public.debts
  add column if not exists disbursement_amount numeric(14, 2)
    check (disbursement_amount is null or disbursement_amount > 0),
  add column if not exists disbursement_expected_date date,
  add column if not exists disbursement_account_id uuid
    references public.accounts (id) on delete set null,
  add column if not exists disbursement_status text
    check (disbursement_status is null or disbursement_status in ('pending', 'received')),
  add column if not exists disbursement_transaction_id uuid
    references public.transactions (id) on delete set null;

alter table public.debts drop constraint if exists debts_disbursement_check;
alter table public.debts add constraint debts_disbursement_check
  check ((disbursement_status is null) = (disbursement_amount is null));

alter table public.transactions
  add column if not exists is_loan_proceeds boolean not null default false,
  add column if not exists debt_id uuid references public.debts (id) on delete set null;

alter table public.transactions drop constraint if exists transactions_loan_proceeds_shape_check;
alter table public.transactions add constraint transactions_loan_proceeds_shape_check
  check (
    not is_loan_proceeds
    or (type = 'transfer' and transfer_direction = 'in' and transfer_pair_id is null and not is_adjustment)
  );

create index if not exists idx_transactions_debt on public.transactions (debt_id) where debt_id is not null;

-- Registra la llegada del préstamo. Idempotente: si ya se registró, devuelve
-- el mismo movimiento. SECURITY INVOKER: aplica RLS.
create or replace function public.record_loan_received(
  p_debt_id uuid,
  p_account_id uuid,
  p_amount numeric,
  p_date date,
  p_notes text default null
) returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_debt record;
  v_currency char(3);
  v_tx uuid;
begin
  if v_user is null then
    raise exception 'No autenticado';
  end if;
  select id, creditor_name, currency, disbursement_status, disbursement_transaction_id
    into v_debt
    from public.debts where id = p_debt_id and user_id = v_user
    for update;
  if not found then
    raise exception 'Deuda no encontrada';
  end if;
  if v_debt.disbursement_status is null then
    raise exception 'Esta deuda no es un préstamo por recibir';
  end if;
  if v_debt.disbursement_status = 'received' then
    return v_debt.disbursement_transaction_id;
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'El monto debe ser mayor a 0';
  end if;
  select currency into v_currency from public.accounts where id = p_account_id and user_id = v_user;
  if v_currency is null then
    raise exception 'Cuenta no encontrada';
  end if;
  if v_currency <> v_debt.currency then
    raise exception 'La cuenta debe estar en la moneda del préstamo (%)', v_debt.currency;
  end if;

  insert into public.transactions
    (user_id, account_id, type, transfer_direction, is_loan_proceeds, debt_id, amount, currency,
     description, notes, transaction_date)
  values
    (v_user, p_account_id, 'transfer', 'in', true, p_debt_id, p_amount, v_currency,
     left('Préstamo recibido: ' || v_debt.creditor_name, 200), p_notes, coalesce(p_date, current_date))
  returning id into v_tx;

  update public.debts
     set disbursement_status = 'received',
         disbursement_amount = p_amount,
         disbursement_account_id = p_account_id,
         disbursement_transaction_id = v_tx
   where id = p_debt_id;

  return v_tx;
end;
$$;
