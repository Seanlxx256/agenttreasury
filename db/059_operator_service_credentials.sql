ALTER TABLE work_item_operators ADD COLUMN identity_kind text NOT NULL DEFAULT 'person' CHECK(identity_kind IN ('person','service')),
  ADD COLUMN expires_at timestamptz,
  ADD CHECK(identity_kind='person' OR (role='operations' AND expires_at IS NOT NULL AND permissions <@ ARRAY['read','open','collect-evidence']));
CREATE TRIGGER fixed_operator_identity_kind BEFORE UPDATE OF identity_kind ON work_item_operators
  FOR EACH ROW WHEN(OLD.identity_kind IS DISTINCT FROM NEW.identity_kind) EXECUTE FUNCTION reject_work_item_reparent();

CREATE TABLE operator_credential_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,organization_id text NOT NULL REFERENCES work_item_organizations,
  operator_id text NOT NULL REFERENCES work_item_operators,identity_kind text NOT NULL,actor_database_role text NOT NULL,
  action text NOT NULL,target_role text NOT NULL,permissions text[] NOT NULL,expires_at timestamptz,revoked_at timestamptz,
  previous_grants jsonb,secret_rotated boolean NOT NULL,occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX operator_credential_events_scope ON operator_credential_events(organization_id,id DESC);
CREATE TRIGGER immutable_credential_events BEFORE UPDATE OR DELETE ON operator_credential_events FOR EACH ROW EXECUTE FUNCTION reject_work_item_reparent();
CREATE FUNCTION audit_operator_credential() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE event_action text;
BEGIN
  IF TG_OP='INSERT' THEN event_action:='created';
  ELSIF NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN event_action:='revocation-changed';
  ELSIF NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN event_action:='lifetime-changed';
  ELSIF NEW.token_digest IS DISTINCT FROM OLD.token_digest THEN event_action:='rotated';
  ELSIF NEW.permissions IS DISTINCT FROM OLD.permissions OR NEW.role IS DISTINCT FROM OLD.role THEN event_action:='grants-changed';
  ELSE RETURN NEW; END IF;
  INSERT INTO operator_credential_events(organization_id,operator_id,identity_kind,actor_database_role,action,target_role,permissions,expires_at,revoked_at,previous_grants,secret_rotated)
  VALUES(NEW.organization_id,NEW.operator_id,NEW.identity_kind,session_user,event_action,NEW.role,NEW.permissions,NEW.expires_at,NEW.revoked_at,
    CASE WHEN TG_OP='UPDATE' THEN jsonb_build_object('role',OLD.role,'permissions',OLD.permissions,'expiresAt',OLD.expires_at,'revokedAt',OLD.revoked_at) END,
    CASE WHEN TG_OP='UPDATE' THEN NEW.token_digest IS DISTINCT FROM OLD.token_digest ELSE false END);
  RETURN NEW;
END $$;
CREATE TRIGGER capture_operator_credential_event AFTER INSERT OR UPDATE ON work_item_operators
  FOR EACH ROW EXECUTE FUNCTION audit_operator_credential();
