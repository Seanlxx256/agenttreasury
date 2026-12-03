ALTER TABLE gateway_investigation_work_items
  ADD COLUMN assignee_id text REFERENCES work_item_operators,
  ADD COLUMN priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('urgent','high','normal','low'));
ALTER TABLE supplier_fee_cases
  ADD COLUMN assignee_id text REFERENCES work_item_operators,
  ADD COLUMN priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('urgent','high','normal','low'));
ALTER TABLE gateway_investigation_work_item_events
  DROP CONSTRAINT gateway_investigation_work_item_events_action_check,
  ADD CHECK(action IN ('opened','assigned','escalated','accepted','follow-up','routed')),
  ADD COLUMN routing jsonb;
ALTER TABLE supplier_fee_case_events
  DROP CONSTRAINT supplier_fee_case_events_action_check,
  ADD CHECK(action IN ('opened','reopened','follow-up','link-work-item','resolve','routed')),
  ADD COLUMN routing jsonb;
-- Historical events retain null routing: who owned a case before this migration is unknown.
CREATE FUNCTION capture_case_routing() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='gateway_investigation_work_item_events' THEN
    SELECT jsonb_build_object('assigneeId',w.assignee_id,'priority',w.priority,'dueAt',w.review_due_at)
      INTO NEW.routing FROM gateway_investigation_work_items w WHERE w.id=NEW.work_item_id;
  ELSE
    SELECT jsonb_build_object('assigneeId',c.assignee_id,'priority',c.priority,'dueAt',c.review_due_at)
      INTO NEW.routing FROM supplier_fee_cases c WHERE c.id=NEW.case_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER record_payment_case_routing BEFORE INSERT ON gateway_investigation_work_item_events FOR EACH ROW EXECUTE FUNCTION capture_case_routing();
CREATE TRIGGER record_fee_case_routing BEFORE INSERT ON supplier_fee_case_events FOR EACH ROW EXECUTE FUNCTION capture_case_routing();
CREATE TRIGGER immutable_payment_case_events BEFORE UPDATE OR DELETE ON gateway_investigation_work_item_events FOR EACH ROW EXECUTE FUNCTION reject_work_item_reparent();
CREATE INDEX open_assigned_payment_cases ON gateway_investigation_work_items(organization_id,assignee_id,review_due_at,id) WHERE status<>'reviewed';
CREATE INDEX open_assigned_supplier_cases ON supplier_fee_cases(organization_id,assignee_id,review_due_at,id) WHERE status='open';

CREATE FUNCTION guard_case_assignee() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE required_role text;
BEGIN
  IF NEW.assignee_id IS NULL THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME='gateway_investigation_work_items' THEN
    required_role:=NEW.owner;
    IF TG_OP='UPDATE' AND NEW.assignee_id=OLD.assignee_id AND NEW.owner=OLD.owner AND NEW.organization_id=OLD.organization_id THEN RETURN NEW; END IF;
  ELSE
    required_role:='finance';
    IF TG_OP='UPDATE' AND NEW.assignee_id=OLD.assignee_id AND NEW.organization_id=OLD.organization_id THEN RETURN NEW; END IF;
  END IF;
  PERFORM 1 FROM work_item_operators o WHERE o.operator_id=NEW.assignee_id AND o.organization_id=NEW.organization_id
    AND o.role=required_role AND o.revoked_at IS NULL AND o.permissions && ARRAY['follow-up','accept'] FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ineligible case assignee' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER valid_payment_assignee BEFORE INSERT OR UPDATE OF assignee_id,owner,organization_id ON gateway_investigation_work_items
  FOR EACH ROW EXECUTE FUNCTION guard_case_assignee();
CREATE TRIGGER valid_fee_assignee BEFORE INSERT OR UPDATE OF assignee_id,organization_id ON supplier_fee_cases
  FOR EACH ROW EXECUTE FUNCTION guard_case_assignee();
