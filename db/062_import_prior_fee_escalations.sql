-- Preserve escalations recorded before the finance queue existed. Attribute the original
-- decision to its actual operator; the import event itself is a migration action.
ALTER TABLE supplier_fee_case_events DROP CONSTRAINT supplier_fee_case_events_action_check,
  ADD CHECK(action IN ('opened','reopened','follow-up','link-work-item','resolve','routed','imported-escalation'));

WITH first_escalation AS (
  SELECT DISTINCT ON (s.id,d.request_id) d.id AS decision_id,s.id AS statement_id,
    s.organization_id,d.request_id
  FROM supplier_statement_decisions d
  JOIN supplier_statement_reviews r ON r.id=d.review_id
  JOIN supplier_statements s ON s.id=r.statement_id
  WHERE d.action='escalate'
  ORDER BY s.id,d.request_id,d.id
), imported AS (
  INSERT INTO supplier_fee_cases(decision_id,statement_id,organization_id,request_id)
  SELECT decision_id,statement_id,organization_id,request_id FROM first_escalation
  ON CONFLICT(statement_id,request_id) DO NOTHING
  RETURNING id,decision_id,version
)
INSERT INTO supplier_fee_case_events(case_id,version,action,note,actor_role,operator_id,review_id)
SELECT i.id,i.version,'imported-escalation',
  'Earlier finance escalation imported into the case queue. See original statement decisions for the operator, reason and time.',
  'migration',NULL,d.review_id
FROM imported i JOIN supplier_statement_decisions d ON d.id=i.decision_id;

CREATE INDEX supplier_decisions_by_purchase ON supplier_statement_decisions(request_id,id DESC);
