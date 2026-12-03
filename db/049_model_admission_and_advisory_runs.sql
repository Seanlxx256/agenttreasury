CREATE TABLE operator_model_admissions (
  id uuid PRIMARY KEY, organization_id text NOT NULL REFERENCES work_item_organizations, purpose text NOT NULL,
  operator_id text REFERENCES work_item_operators, started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL, finished_at timestamptz
);
CREATE INDEX operator_model_recent ON operator_model_admissions(organization_id,started_at DESC);
CREATE INDEX operator_model_active ON operator_model_admissions(expires_at) WHERE finished_at IS NULL;

CREATE TABLE operator_advisory_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, organization_id text NOT NULL REFERENCES work_item_organizations,
  work_item_id bigint REFERENCES gateway_investigation_work_items, fee_review_id bigint REFERENCES supplier_statement_reviews,
  subject uuid NOT NULL, attempt text NOT NULL, planner text NOT NULL CHECK(planner IN ('rules','model')),
  algorithm text NOT NULL, model text, operator_id text REFERENCES work_item_operators,
  lease_id uuid NOT NULL, lease_until timestamptz NOT NULL, generation integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'running' CHECK(status IN ('running','completed','failed','cancelled')),
  result jsonb, started_at timestamptz NOT NULL DEFAULT clock_timestamp(), finished_at timestamptz,
  CHECK(num_nonnulls(work_item_id,fee_review_id)=1), CHECK((planner='model')=(model IS NOT NULL)),
  CHECK((status='running')=(finished_at IS NULL))
);
CREATE UNIQUE INDEX operator_advisory_work_attempt ON operator_advisory_runs(work_item_id,subject,attempt) WHERE work_item_id IS NOT NULL;
CREATE UNIQUE INDEX operator_advisory_fee_attempt ON operator_advisory_runs(fee_review_id,subject,attempt) WHERE fee_review_id IS NOT NULL;
