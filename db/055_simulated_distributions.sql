CREATE TABLE simulated_distribution_reviews (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,organization_id text NOT NULL REFERENCES work_item_organizations,
  reference text NOT NULL,source_digest text NOT NULL,input jsonb NOT NULL,report jsonb NOT NULL,
  recorded_by text REFERENCES work_item_operators,recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(organization_id,reference)
);
CREATE TRIGGER immutable_distribution_reviews BEFORE UPDATE OR DELETE ON simulated_distribution_reviews
  FOR EACH ROW EXECUTE FUNCTION reject_work_item_reparent();
CREATE INDEX simulated_distribution_org_page ON simulated_distribution_reviews(organization_id,id DESC);
