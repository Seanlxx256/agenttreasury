CREATE TABLE supplier_party_replies (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,statement_id bigint NOT NULL REFERENCES supplier_statements,
  request_id uuid NOT NULL REFERENCES gateway_demo_purchases,kind text NOT NULL CHECK(kind IN ('retry-timeline','credit-memo')),
  party text NOT NULL CHECK(party IN ('buyer','merchant')),revision integer NOT NULL CHECK(revision>0),
  coverage text NOT NULL CHECK(coverage IN ('partial','complete')),source_ref text NOT NULL,
  observed_at timestamptz NOT NULL,document jsonb NOT NULL CHECK(jsonb_typeof(document)='object'),source_digest text NOT NULL,
  recorded_by text REFERENCES work_item_operators,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(statement_id,request_id,kind,party,revision)
);
CREATE TRIGGER immutable_supplier_party_replies BEFORE UPDATE OR DELETE ON supplier_party_replies
  FOR EACH ROW EXECUTE FUNCTION reject_work_item_reparent();
CREATE INDEX supplier_party_replies_lookup ON supplier_party_replies(statement_id,request_id,kind,party,revision DESC);
