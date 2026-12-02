CREATE TABLE work_item_organizations (
  id text PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9_-]{0,63}$')
);
INSERT INTO work_item_organizations VALUES ('legacy');

ALTER TABLE agents ADD COLUMN organization_id text NOT NULL DEFAULT 'legacy' REFERENCES work_item_organizations(id);
ALTER TABLE work_item_operators
  ADD COLUMN organization_id text NOT NULL DEFAULT 'legacy' REFERENCES work_item_organizations(id),
  DROP CONSTRAINT work_item_operators_permissions_check,
  ADD CHECK (
    array_ndims(permissions) = 1 AND array_position(permissions, NULL) IS NULL AND
    permissions @> ARRAY['read'] AND
    permissions <@ ARRAY['read', 'open', 'collect-evidence', 'follow-up', 'assign', 'escalate', 'accept']
  );
ALTER TABLE gateway_investigation_runs ADD COLUMN operator_id text REFERENCES work_item_operators(operator_id);

-- A purchase has one ownership path. Taskless pre-budget purchases belong
-- to the original deployment. Runs and their items inherit via foreign keys.
CREATE VIEW work_item_purchase_organizations AS
SELECT p.request_id, p.nonce, coalesce(a.organization_id, 'legacy') AS organization_id
FROM gateway_demo_purchases p
LEFT JOIN research_tasks t ON t.id=p.task_id
LEFT JOIN agents a ON a.id=t.agent_id;

-- All pre-migration items belong to the original deployment. New items
-- copy the scoped parent at intake so a tenant can page its own queue by ID.
ALTER TABLE gateway_investigation_work_items
  ADD COLUMN organization_id text NOT NULL DEFAULT 'legacy' REFERENCES work_item_organizations(id);
ALTER TABLE gateway_investigation_work_items ALTER COLUMN organization_id DROP DEFAULT;
CREATE INDEX gateway_work_items_organization_page ON gateway_investigation_work_items(organization_id, id DESC);

CREATE FUNCTION bind_work_item_organization() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE org text;
BEGIN
  SELECT p.organization_id INTO STRICT org FROM gateway_investigation_runs r
    JOIN work_item_purchase_organizations p ON p.request_id=r.request_id WHERE r.id=NEW.run_id;
  IF NEW.organization_id IS NOT NULL AND NEW.organization_id <> org THEN
    RAISE EXCEPTION 'Work item and source organizations differ' USING ERRCODE='23514';
  END IF;
  NEW.organization_id := org;
  RETURN NEW;
END $$;
CREATE TRIGGER bind_work_item_org BEFORE INSERT ON gateway_investigation_work_items
FOR EACH ROW EXECUTE FUNCTION bind_work_item_organization();

CREATE FUNCTION check_investigation_operator_org() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE org text;
BEGIN
  IF TG_TABLE_NAME='gateway_investigation_runs' THEN
    SELECT organization_id INTO STRICT org FROM work_item_purchase_organizations WHERE request_id=NEW.request_id;
  ELSE
    SELECT organization_id INTO STRICT org FROM gateway_investigation_work_items WHERE id=NEW.work_item_id;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM work_item_operators WHERE operator_id=NEW.operator_id AND organization_id=org AND role=NEW.actor) THEN
    RAISE EXCEPTION 'Investigation actor and source organizations or roles differ' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_run_operator BEFORE INSERT ON gateway_investigation_runs
FOR EACH ROW WHEN (NEW.operator_id IS NOT NULL) EXECUTE FUNCTION check_investigation_operator_org();
CREATE TRIGGER check_event_operator BEFORE INSERT ON gateway_investigation_work_item_events
FOR EACH ROW WHEN (NEW.operator_id IS NOT NULL) EXECUTE FUNCTION check_investigation_operator_org();

-- Keep historical evidence in the original organization, including during
-- long-running investigations. Provision a new principal for a different org.
CREATE FUNCTION reject_work_item_reparent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Investigation ownership cannot be reassigned' USING ERRCODE='23514';
END $$;
CREATE TRIGGER fixed_agent_org BEFORE UPDATE OF organization_id ON agents
FOR EACH ROW WHEN (OLD.organization_id IS DISTINCT FROM NEW.organization_id) EXECUTE FUNCTION reject_work_item_reparent();
CREATE TRIGGER fixed_operator_org BEFORE UPDATE OF organization_id ON work_item_operators
FOR EACH ROW WHEN (OLD.organization_id IS DISTINCT FROM NEW.organization_id) EXECUTE FUNCTION reject_work_item_reparent();
CREATE TRIGGER fixed_task_agent BEFORE UPDATE OF agent_id ON research_tasks
FOR EACH ROW WHEN (OLD.agent_id IS DISTINCT FROM NEW.agent_id) EXECUTE FUNCTION reject_work_item_reparent();
CREATE TRIGGER fixed_purchase_task BEFORE UPDATE OF task_id ON gateway_demo_purchases
FOR EACH ROW WHEN (OLD.task_id IS DISTINCT FROM NEW.task_id) EXECUTE FUNCTION reject_work_item_reparent();
CREATE TRIGGER fixed_run_purchase BEFORE UPDATE OF request_id, report, operator_id ON gateway_investigation_runs
FOR EACH ROW WHEN ((OLD.request_id, OLD.report, OLD.operator_id) IS DISTINCT FROM (NEW.request_id, NEW.report, NEW.operator_id))
EXECUTE FUNCTION reject_work_item_reparent();
CREATE TRIGGER fixed_item_run BEFORE UPDATE OF run_id, organization_id ON gateway_investigation_work_items
FOR EACH ROW WHEN ((OLD.run_id, OLD.organization_id) IS DISTINCT FROM (NEW.run_id, NEW.organization_id))
EXECUTE FUNCTION reject_work_item_reparent();
