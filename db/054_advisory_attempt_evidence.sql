CREATE INDEX operator_model_global_start ON operator_model_admissions(started_at DESC);
CREATE TABLE operator_advisory_attempt_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,run_id bigint NOT NULL REFERENCES operator_advisory_runs,
  generation integer NOT NULL,event text NOT NULL CHECK(event IN ('claimed','expired','completed','failed','cancelled')),
  occurred_at timestamptz NOT NULL,lease_until timestamptz NOT NULL,operator_id text REFERENCES work_item_operators,
  UNIQUE(run_id,generation,event)
);
INSERT INTO operator_advisory_attempt_events(run_id,generation,event,occurred_at,lease_until,operator_id)
  SELECT id,generation,'claimed',started_at,lease_until,operator_id FROM operator_advisory_runs;
INSERT INTO operator_advisory_attempt_events(run_id,generation,event,occurred_at,lease_until,operator_id)
  SELECT id,generation,status,finished_at,lease_until,operator_id FROM operator_advisory_runs WHERE status<>'running';
CREATE TRIGGER fixed_advisory_events BEFORE UPDATE OR DELETE ON operator_advisory_attempt_events FOR EACH ROW EXECUTE FUNCTION reject_work_item_reparent();

CREATE FUNCTION guard_advisory_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Advisory attempts are retained' USING ERRCODE='23514'; END IF;
  IF OLD.status<>'running' OR (OLD.organization_id,OLD.work_item_id,OLD.fee_review_id,OLD.subject,OLD.attempt,OLD.planner,OLD.model,OLD.algorithm)
    IS DISTINCT FROM (NEW.organization_id,NEW.work_item_id,NEW.fee_review_id,NEW.subject,NEW.attempt,NEW.planner,NEW.model,NEW.algorithm) THEN
    RAISE EXCEPTION 'Advisory attempt identity and terminal records are immutable' USING ERRCODE='23514';
  END IF;
  IF NEW.status='running' THEN
    IF OLD.lease_until>clock_timestamp() OR NEW.generation<>OLD.generation+1 OR NEW.lease_id=OLD.lease_id OR NEW.result IS NOT NULL THEN
      RAISE EXCEPTION 'An active lease cannot be replaced' USING ERRCODE='23514';
    END IF;
  ELSIF (OLD.lease_id,OLD.generation,OLD.started_at,OLD.operator_id,OLD.lease_until)
     IS DISTINCT FROM (NEW.lease_id,NEW.generation,NEW.started_at,NEW.operator_id,NEW.lease_until) THEN
    RAISE EXCEPTION 'Only the current lease can finish' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_advisory_attempt BEFORE UPDATE OR DELETE ON operator_advisory_runs FOR EACH ROW EXECUTE FUNCTION guard_advisory_attempt();

CREATE FUNCTION record_advisory_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.generation<>OLD.generation THEN
    INSERT INTO operator_advisory_attempt_events(run_id,generation,event,occurred_at,lease_until,operator_id)
      VALUES(OLD.id,OLD.generation,'expired',clock_timestamp(),OLD.lease_until,OLD.operator_id);
  END IF;
  INSERT INTO operator_advisory_attempt_events(run_id,generation,event,occurred_at,lease_until,operator_id)
    VALUES(NEW.id,NEW.generation,CASE WHEN NEW.status='running' THEN 'claimed' ELSE NEW.status END,
      coalesce(NEW.finished_at,NEW.started_at),NEW.lease_until,NEW.operator_id);
  RETURN NEW;
END $$;
CREATE TRIGGER audit_advisory_attempt AFTER INSERT OR UPDATE ON operator_advisory_runs FOR EACH ROW EXECUTE FUNCTION record_advisory_attempt();
