ALTER TABLE supplier_billing_terms ADD COLUMN qualifications jsonb NOT NULL DEFAULT '[]'
  CHECK (jsonb_typeof(qualifications)='array' AND jsonb_array_length(qualifications)<=8);
