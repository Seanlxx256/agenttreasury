-- A previously seen evidence hash may become current again. The ordered capture
-- history is separate from deduplicated immutable snapshot contents.
ALTER TABLE supplier_statement_reviews ADD UNIQUE(statement_id,id);
CREATE TABLE supplier_review_captures (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,statement_id bigint NOT NULL,review_id bigint NOT NULL,
  captured_by text REFERENCES work_item_operators,captured_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(statement_id,review_id) REFERENCES supplier_statement_reviews(statement_id,id)
);
INSERT INTO supplier_review_captures(statement_id,review_id,captured_by,captured_at)
  SELECT statement_id,id,recorded_by,created_at FROM supplier_statement_reviews ORDER BY id;
CREATE INDEX supplier_capture_latest ON supplier_review_captures(statement_id,id DESC);
CREATE TRIGGER immutable_supplier_capture BEFORE UPDATE OR DELETE ON supplier_review_captures FOR EACH ROW EXECUTE FUNCTION reject_work_item_reparent();
CREATE INDEX supplier_statement_org_page ON supplier_statements(organization_id,id DESC);
CREATE INDEX procurement_application_org_page ON supplier_procurement_requests(organization_id,id DESC);
CREATE INDEX gateway_purchase_authorization_time ON gateway_demo_purchases(authorized_at,request_id);
CREATE INDEX gateway_journal_posted_time ON gateway_payment_journal(posted_at,request_id);
CREATE INDEX gateway_refund_posted_time ON gateway_payment_refunds(posted_at,request_id);
