ALTER TABLE operator_access_denials DROP CONSTRAINT operator_access_denials_status_check,
  ADD CHECK(status IN (401,403,404) OR (status=429 AND reason='MODEL_ADMISSION_LIMIT') OR
    (status=409 AND reason='MODEL_ATTEMPT_IN_PROGRESS'));
CREATE INDEX operator_model_admissions_org_purpose ON operator_model_admissions(organization_id,purpose,started_at DESC);
