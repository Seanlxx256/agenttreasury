-- Backups of the same deployment share this identity across PostgreSQL timelines.
CREATE TABLE operator_recovery_lineage (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  deployment_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid()
);
INSERT INTO operator_recovery_lineage(singleton) VALUES(true);
CREATE TRIGGER immutable_operator_recovery_lineage BEFORE UPDATE OR DELETE ON operator_recovery_lineage
  FOR EACH ROW EXECUTE FUNCTION reject_work_item_reparent();

CREATE TABLE operator_recovery_applications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  checkpoint_sha256 text NOT NULL UNIQUE CHECK(checkpoint_sha256 ~ '^[0-9a-f]{64}$'),
  captured_at timestamptz NOT NULL,
  threshold_at timestamptz NOT NULL,
  database_actor text NOT NULL DEFAULT session_user,
  applied_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  newly_disabled jsonb NOT NULL CHECK(jsonb_typeof(newly_disabled)='array')
);
CREATE TRIGGER immutable_operator_recovery_application BEFORE UPDATE OR DELETE ON operator_recovery_applications
  FOR EACH ROW EXECUTE FUNCTION reject_work_item_reparent();
