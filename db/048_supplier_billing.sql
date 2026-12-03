-- Buyer-side, append-only evidence. No trigger or job can execute a payment.
CREATE TABLE supplier_billing_terms (
  organization_id text NOT NULL REFERENCES work_item_organizations,
  merchant_id uuid NOT NULL REFERENCES gateway_merchants,
  version text NOT NULL, basis text NOT NULL CHECK (basis IN ('successful-delivery','execution')),
  unit_price numeric(28,0) NOT NULL CHECK (unit_price > 0),
  effective_from timestamptz NOT NULL, clause text NOT NULL,
  recorded_by text REFERENCES work_item_operators, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, merchant_id, version),
  UNIQUE (organization_id, merchant_id, effective_from)
);

-- Each record describes one independent source export for one purchase.
-- Partial exports establish a lower bound only; versioning retains corrections.
CREATE TABLE supplier_service_evidence (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id text NOT NULL REFERENCES work_item_organizations, merchant_id uuid NOT NULL REFERENCES gateway_merchants,
  request_id uuid NOT NULL REFERENCES gateway_demo_purchases,
  kind text NOT NULL CHECK (kind IN ('delivery-receipt','execution-log')),
  revision integer NOT NULL CHECK (revision > 0), coverage text NOT NULL CHECK (coverage IN ('partial','complete')),
  source_ref text NOT NULL, source_digest text NOT NULL CHECK (source_digest ~ '^[a-f0-9]{64}$'),
  observed_at timestamptz NOT NULL, entries jsonb NOT NULL CHECK (jsonb_typeof(entries)='array'),
  recorded_by text REFERENCES work_item_operators, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, merchant_id, request_id, kind, revision)
);

CREATE TABLE supplier_statements (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, organization_id text NOT NULL REFERENCES work_item_organizations,
  merchant_id uuid NOT NULL REFERENCES gateway_merchants, reference text NOT NULL,
  period_start timestamptz NOT NULL, period_end timestamptz NOT NULL CHECK(period_end > period_start),
  version text NOT NULL, content_hash text NOT NULL, lines jsonb NOT NULL CHECK(jsonb_typeof(lines)='array'),
  imported_by text REFERENCES work_item_operators, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(organization_id,merchant_id,reference),
  FOREIGN KEY(organization_id,merchant_id,version) REFERENCES supplier_billing_terms
);

CREATE TABLE supplier_statement_reviews (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, statement_id bigint NOT NULL REFERENCES supplier_statements,
  evidence_hash text NOT NULL, report jsonb NOT NULL,
  recorded_by text REFERENCES work_item_operators, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(statement_id,evidence_hash)
);

CREATE TABLE supplier_statement_decisions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, review_id bigint NOT NULL REFERENCES supplier_statement_reviews,
  request_id uuid NOT NULL, action text NOT NULL CHECK(action IN ('accept','inquire','escalate')),
  reason text NOT NULL, operator_id text REFERENCES work_item_operators, role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(review_id,request_id,action)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['supplier_billing_terms','supplier_service_evidence','supplier_statements',
    'supplier_statement_reviews','supplier_statement_decisions'] LOOP
    EXECUTE format('CREATE TRIGGER immutable_row BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION reject_work_item_reparent()',t);
  END LOOP;
END $$;
