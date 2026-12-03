-- PostgreSQL row locks require UPDATE on at least one column. Runtime accounts
-- receive this privilege only on an immutable identity column of lock-only tables.
DO $$
DECLARE item record;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('payment_journal','intent_id'), ('gateway_payment_journal','request_id'),
    ('services','id'), ('task_services','task_id'), ('gateway_task_grants','task_id')
  ) AS keyed(table_name, column_name) LOOP
    EXECUTE format('CREATE TRIGGER immutable_pilot_lock_key BEFORE UPDATE OF %2$I ON %1$I
      FOR EACH ROW WHEN (OLD.%2$I IS DISTINCT FROM NEW.%2$I) EXECUTE FUNCTION reject_work_item_reparent()',
      item.table_name, item.column_name);
  END LOOP;
END $$;
