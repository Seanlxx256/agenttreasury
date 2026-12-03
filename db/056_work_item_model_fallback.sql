ALTER TABLE gateway_investigation_work_items ADD COLUMN model_failure jsonb,
  ADD CONSTRAINT documented_work_item_fallback CHECK(model_failure IS NULL OR
    (planner='rules' AND jsonb_typeof(model_failure)='object' AND
     model_failure ?& ARRAY['planner','model','trace'] AND model_failure->>'planner'='model' AND
     jsonb_typeof(model_failure->'model')='string' AND jsonb_typeof(model_failure->'trace')='object' AND
     (model_failure->'trace') ? 'stop' AND model_failure->'trace'->>'stop' IN ('policy-unavailable','policy-timeout')));

CREATE TRIGGER immutable_initial_work_item_evidence
  BEFORE UPDATE OF trace, planner, model, model_failure, incident ON gateway_investigation_work_items
  FOR EACH ROW WHEN ((OLD.trace,OLD.planner,OLD.model,OLD.model_failure,OLD.incident)
                   IS DISTINCT FROM (NEW.trace,NEW.planner,NEW.model,NEW.model_failure,NEW.incident))
  EXECUTE FUNCTION reject_work_item_reparent();
