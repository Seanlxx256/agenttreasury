CREATE TABLE supplier_fee_cases (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, decision_id bigint NOT NULL UNIQUE REFERENCES supplier_statement_decisions,
  statement_id bigint NOT NULL REFERENCES supplier_statements, organization_id text NOT NULL REFERENCES work_item_organizations,
  request_id uuid NOT NULL, status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved')),
  version integer NOT NULL DEFAULT 1, opened_at timestamptz NOT NULL DEFAULT now(),
  review_due_at timestamptz NOT NULL DEFAULT(now()+interval '24 hours'),
  UNIQUE(statement_id,request_id)
);
CREATE INDEX supplier_case_queue ON supplier_fee_cases(organization_id,status,id DESC);
CREATE TABLE supplier_fee_case_events (
  case_id bigint NOT NULL REFERENCES supplier_fee_cases, version integer NOT NULL, action text NOT NULL CHECK(action IN ('opened','reopened','follow-up','link-work-item','resolve')),
  note text NOT NULL, actor_role text NOT NULL, operator_id text REFERENCES work_item_operators,
  review_id bigint NOT NULL REFERENCES supplier_statement_reviews, work_item_id bigint REFERENCES gateway_investigation_work_items,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(case_id,version)
);
CREATE TRIGGER fixed_supplier_case_events BEFORE UPDATE OR DELETE ON supplier_fee_case_events FOR EACH ROW EXECUTE FUNCTION reject_work_item_reparent();
CREATE TRIGGER fixed_access_denials BEFORE UPDATE OR DELETE ON operator_access_denials FOR EACH ROW EXECUTE FUNCTION reject_work_item_reparent();
