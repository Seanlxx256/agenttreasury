ALTER TABLE supplier_billing_terms DROP CONSTRAINT supplier_billing_terms_basis_check,
  ADD CHECK(basis IN ('successful-delivery','execution','metered-usage')),
  ADD COLUMN meter jsonb,
  ADD CHECK ((basis='metered-usage')=(meter IS NOT NULL)),
  ADD CHECK (meter IS NULL OR (jsonb_typeof(meter)='object' AND meter ?& ARRAY['unit','perQuantity','rounding']
    AND meter->>'unit' IN ('source-code-point','input-token','compute-ms','egress-byte')
    AND meter->>'perQuantity' ~ '^[1-9][0-9]{0,27}$'
    AND meter->>'rounding' IN ('up-per-request','down-per-request','nearest-half-up-per-request')
    AND jsonb_array_length(qualifications)=0));

CREATE TABLE supplier_quantity_readings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,organization_id text NOT NULL REFERENCES work_item_organizations,
  merchant_id uuid NOT NULL REFERENCES gateway_merchants,request_id uuid NOT NULL REFERENCES gateway_demo_purchases,
  party text NOT NULL CHECK(party IN ('buyer','merchant')),unit text NOT NULL CHECK(unit IN ('source-code-point','input-token','compute-ms','egress-byte')),
  revision integer NOT NULL CHECK(revision>0),coverage text NOT NULL CHECK(coverage IN ('partial','complete')),
  source_ref text NOT NULL,observed_at timestamptz NOT NULL,entries jsonb NOT NULL CHECK(jsonb_typeof(entries)='array'),
  source_digest text NOT NULL CHECK(source_digest ~ '^[a-f0-9]{64}$'),recorded_by text REFERENCES work_item_operators,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(organization_id,merchant_id,request_id,party,revision)
);
CREATE TRIGGER immutable_meter_readings BEFORE UPDATE OR DELETE ON supplier_quantity_readings FOR EACH ROW EXECUTE FUNCTION reject_work_item_reparent();
