-- Each correction is a new immutable statement, with exactly one predecessor.
ALTER TABLE supplier_statements DROP CONSTRAINT supplier_statements_organization_id_merchant_id_reference_key,
  ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  ADD COLUMN supersedes_id bigint UNIQUE REFERENCES supplier_statements,
  ADD COLUMN correction_reason text,
  ADD UNIQUE(organization_id,merchant_id,reference,revision),
  ADD CHECK ((revision=1 AND supersedes_id IS NULL AND correction_reason IS NULL) OR
    (revision>1 AND supersedes_id IS NOT NULL AND length(trim(correction_reason)) BETWEEN 1 AND 1000 AND correction_reason IS NOT NULL));

CREATE FUNCTION verify_supplier_statement_parent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.supersedes_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM supplier_statements p WHERE p.id=NEW.supersedes_id AND p.revision+1=NEW.revision AND
    (p.organization_id,p.merchant_id,p.reference,p.version,p.period_start,p.period_end)=
    (NEW.organization_id,NEW.merchant_id,NEW.reference,NEW.version,NEW.period_start,NEW.period_end)
  ) THEN RAISE EXCEPTION 'Statement predecessor mismatch' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_statement_parent BEFORE INSERT ON supplier_statements FOR EACH ROW EXECUTE FUNCTION verify_supplier_statement_parent();
ALTER TABLE supplier_fee_cases ADD COLUMN supersedes_case_id bigint UNIQUE REFERENCES supplier_fee_cases;
ALTER TABLE supplier_fee_case_events DROP CONSTRAINT supplier_fee_case_events_action_check,
  ADD CHECK(action IN ('opened','reopened','follow-up','link-work-item','resolve','routed','imported-escalation','statement-corrected','carried-forward'));
