CREATE TABLE supplier_agreement_attachments (
  organization_id text NOT NULL,
  merchant_id uuid NOT NULL,
  version text NOT NULL,
  clause_id text NOT NULL,
  reference text NOT NULL CHECK (length(trim(reference)) BETWEEN 1 AND 100),
  operative_quote text NOT NULL CHECK (length(trim(operative_quote)) BETWEEN 1 AND 500),
  source_document jsonb NOT NULL,
  approved_by text NOT NULL REFERENCES work_item_operators(operator_id),
  approved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id,merchant_id,version,clause_id),
  FOREIGN KEY (organization_id,merchant_id,version)
    REFERENCES supplier_billing_terms(organization_id,merchant_id,version)
);
CREATE TRIGGER immutable_agreement_attachment BEFORE UPDATE OR DELETE ON supplier_agreement_attachments
  FOR EACH ROW EXECUTE FUNCTION reject_work_item_reparent();
