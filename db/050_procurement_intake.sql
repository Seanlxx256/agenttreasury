CREATE TABLE procurement_discovery_pages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, organization_id text NOT NULL REFERENCES work_item_organizations,
  source text NOT NULL CHECK(source IN ('circle-public','test-fixture')), query_text text NOT NULL,
  page_offset integer NOT NULL, snapshot jsonb NOT NULL, digest text NOT NULL, captured_at timestamptz NOT NULL DEFAULT now(),
  recorded_by text NOT NULL REFERENCES work_item_operators
);
CREATE TABLE supplier_procurement_requests (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, organization_id text NOT NULL REFERENCES work_item_organizations,
  discovery_id bigint NOT NULL REFERENCES procurement_discovery_pages, offer_hash text NOT NULL, offer jsonb NOT NULL,
  delivery_terms text NOT NULL, reason text NOT NULL, requester text NOT NULL REFERENCES work_item_operators,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(discovery_id,offer_hash)
);
CREATE TABLE supplier_procurement_events (
  request_id bigint NOT NULL REFERENCES supplier_procurement_requests, version integer NOT NULL CHECK(version>0),
  decision text NOT NULL CHECK(decision IN ('approved','declined','revoked')), reviewer text NOT NULL REFERENCES work_item_operators,
  reason text NOT NULL, valid_until timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(request_id,version),CHECK((decision='approved')=(valid_until IS NOT NULL))
);
CREATE TABLE task_procurement_bindings (
  task_id uuid PRIMARY KEY REFERENCES gateway_task_grants, request_id bigint NOT NULL REFERENCES supplier_procurement_requests,
  operator_id text NOT NULL REFERENCES work_item_operators, effective_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE task_procurement_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, task_id uuid NOT NULL REFERENCES gateway_task_grants,
  request_id bigint NOT NULL REFERENCES supplier_procurement_requests,operator_id text NOT NULL REFERENCES work_item_operators,
  created_at timestamptz NOT NULL DEFAULT now()
);
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['procurement_discovery_pages','supplier_procurement_requests','supplier_procurement_events','task_procurement_history'] LOOP
    EXECUTE format('CREATE TRIGGER immutable_row BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION reject_work_item_reparent()',t);
  END LOOP;
END $$;
CREATE TRIGGER immutable_purchase_merchant BEFORE UPDATE OF merchant_id ON gateway_demo_purchases
  FOR EACH ROW WHEN (OLD.merchant_id IS DISTINCT FROM NEW.merchant_id) EXECUTE FUNCTION reject_work_item_reparent();
