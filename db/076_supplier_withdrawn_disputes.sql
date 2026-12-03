ALTER TABLE supplier_fee_cases
  ADD COLUMN awaiting_correction_review boolean NOT NULL DEFAULT false,
  ADD CHECK (NOT awaiting_correction_review OR status='open');
ALTER TABLE supplier_fee_case_events DROP CONSTRAINT supplier_fee_case_events_action_check,
  ADD CHECK (action IN ('opened','reopened','follow-up','link-work-item','resolve','routed',
    'imported-escalation','statement-corrected','carried-forward','line-removed','acknowledge-correction'));

-- Earlier revisions closed a disputed supplier-only request when the replacement
-- omitted it. Reopen exactly those cases, preserving the original event and actor.
WITH historical AS (
  SELECT c.id, e.review_id FROM supplier_fee_cases c
  JOIN supplier_fee_case_events e ON e.case_id=c.id AND e.version=c.version
  WHERE c.status='resolved' AND e.action='statement-corrected'
    AND NOT EXISTS (SELECT 1 FROM supplier_fee_cases next WHERE next.supersedes_case_id=c.id)
), reopened AS (
  UPDATE supplier_fee_cases c SET status='open',awaiting_correction_review=true,version=c.version+1
  FROM historical h WHERE h.id=c.id RETURNING c.id,c.version,h.review_id
)
INSERT INTO supplier_fee_case_events(case_id,version,action,note,actor_role,review_id)
SELECT id,version,'line-removed','Earlier statement correction closed a disputed line without a successor. Review the effective statement before closing.','migration',review_id
FROM reopened;
