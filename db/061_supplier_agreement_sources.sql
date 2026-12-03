ALTER TABLE supplier_billing_terms ADD COLUMN source_document jsonb,
  ADD CHECK(source_document IS NULL OR (jsonb_typeof(source_document)='object'
    AND source_document ?& ARRAY['reference','sha256','encoding','text','base','qualifications']
    AND source_document->>'encoding'='utf-8' AND source_document->>'sha256' ~ '^[0-9a-f]{64}$'));
