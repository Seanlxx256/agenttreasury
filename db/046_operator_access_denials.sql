CREATE TABLE operator_access_denials (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  request_id text NOT NULL,
  organization_id text,
  operator_id text,
  role text,
  method text NOT NULL,
  route text NOT NULL,
  action text,
  target_id text,
  status integer NOT NULL CHECK (status IN (401,403,404)),
  reason text NOT NULL
);
CREATE INDEX operator_access_denials_org_time ON operator_access_denials(organization_id, occurred_at DESC);
