CREATE TABLE supplier_review_handoffs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id text NOT NULL REFERENCES work_item_organizations,
  statement_id bigint NOT NULL, review_id bigint NOT NULL,
  request_id uuid NOT NULL, advisory_id bigint REFERENCES operator_advisory_runs,
  attempt text NOT NULL, operator_id text NOT NULL REFERENCES work_item_operators,
  evidence_sha256 text NOT NULL CHECK(evidence_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(statement_id,review_id) REFERENCES supplier_statement_reviews(statement_id,id),
  UNIQUE(organization_id,operator_id,attempt)
);
CREATE INDEX supplier_handoff_item ON supplier_review_handoffs(organization_id,statement_id,review_id,request_id,id DESC);
CREATE TRIGGER immutable_supplier_handoff BEFORE UPDATE OR DELETE ON supplier_review_handoffs
  FOR EACH ROW EXECUTE FUNCTION reject_work_item_reparent();
