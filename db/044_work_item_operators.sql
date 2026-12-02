CREATE TABLE work_item_operators (
  operator_id text PRIMARY KEY CHECK (operator_id ~ '^[a-z][a-z0-9._-]{0,63}$'),
  role text NOT NULL CHECK (role IN ('operations', 'finance')),
  permissions text[] NOT NULL CHECK (
    array_ndims(permissions) = 1 AND array_position(permissions, NULL) IS NULL AND
    permissions @> ARRAY['read'] AND
    permissions <@ ARRAY['read', 'open', 'follow-up', 'assign', 'escalate', 'accept']
  ),
  token_digest bytea NOT NULL UNIQUE CHECK (octet_length(token_digest) = 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

-- Prior events are attributable only to their recorded shared role.
ALTER TABLE gateway_investigation_work_item_events
  ADD COLUMN operator_id text REFERENCES work_item_operators(operator_id);
