-- NULL preserves the historical deployment-selected planner for old agreements.
ALTER TABLE supplier_billing_terms ADD COLUMN investigation_profile text
  CHECK(investigation_profile IN ('core','extended','rules-only'));
