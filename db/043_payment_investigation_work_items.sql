CREATE TABLE gateway_investigation_work_items (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id bigint NOT NULL REFERENCES gateway_investigation_runs(id),
  incident text NOT NULL CHECK (incident IN ('payment-timeout', 'missing-delivery', 'amount-mismatch')),
  planner text NOT NULL CHECK (planner IN ('rules', 'model')),
  model text,
  trace jsonb NOT NULL CHECK (jsonb_typeof(trace) = 'object'),
  owner text NOT NULL DEFAULT 'operations' CHECK (owner IN ('operations', 'finance')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'escalated', 'reviewed')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  review_due_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  UNIQUE (run_id, incident),
  CHECK ((planner = 'model') = (model IS NOT NULL)),
  CHECK (status <> 'escalated' OR owner = 'finance')
);

CREATE TABLE gateway_investigation_work_item_events (
  work_item_id bigint NOT NULL REFERENCES gateway_investigation_work_items(id),
  version integer NOT NULL CHECK (version > 0),
  actor text NOT NULL CHECK (actor IN ('operations', 'finance')),
  action text NOT NULL CHECK (action IN ('opened', 'assigned', 'escalated', 'accepted', 'follow-up')),
  owner text NOT NULL CHECK (owner IN ('operations', 'finance')),
  status text NOT NULL CHECK (status IN ('open', 'escalated', 'reviewed')),
  note text NOT NULL CHECK (length(btrim(note)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (work_item_id, version)
);
