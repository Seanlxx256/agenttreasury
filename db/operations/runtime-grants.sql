-- Run after migrations. Each service connects with its own runtime login.
GRANT SELECT ON schema_migrations, agents, research_tasks, task_services, services, daily_spend,
  payment_intents, payment_journal, payment_journal_lines, outbox, refund_requests, refund_authorizations,
  payment_refunds, refund_journal_lines, finance_refund_jobs, merchant_deliveries, audit_history,
  wallet_funding, funding_journal_lines, reconciliation_runs, gateway_demo_purchases, gateway_demo_deliveries,
  gateway_payment_observations, gateway_payment_journal, gateway_payment_journal_lines, gateway_payment_refunds,
  gateway_refund_journal_lines, gateway_purchase_refund_evidence, gateway_refund_requests,
  gateway_refund_authorizations, gateway_delivery_disputes, gateway_task_grants, gateway_merchants,
  gateway_signatures, gateway_triage_reviews, gateway_reconciliation_cases, gateway_case_events, gateway_worker_health,
  gateway_balance_blocks, gateway_balance_cursors, gateway_balance_discrepancies, gateway_balance_evidence,
  gateway_balance_events, gateway_balance_heads, gateway_balance_scans, gateway_case_packets,
  gateway_investigation_checkpoints, gateway_investigation_runs, gateway_investigation_work_items,
  gateway_investigation_work_item_events, work_item_operators, work_item_organizations,
  work_item_purchase_organizations, operator_advisory_runs, operator_advisory_attempt_events, operator_model_admissions,
  operator_recovery_applications, supplier_billing_terms, supplier_service_evidence, supplier_quantity_readings,
  supplier_party_replies, supplier_statements, supplier_statement_reviews, supplier_statement_decisions,
  supplier_review_captures, supplier_review_handoffs, supplier_fee_cases, supplier_fee_case_events,
  procurement_discovery_pages, supplier_procurement_requests, supplier_procurement_events,
  task_procurement_bindings, task_procurement_history, simulated_distribution_reviews TO at_pilot_api;
GRANT INSERT ON payment_intents, outbox, refund_requests, gateway_refund_requests,
  gateway_delivery_disputes, audit_history, daily_spend, gateway_investigation_runs,
  gateway_investigation_work_items, gateway_investigation_work_item_events, operator_access_denials,
  operator_model_admissions, operator_advisory_runs, operator_advisory_attempt_events,
  supplier_billing_terms, supplier_service_evidence, supplier_quantity_readings, supplier_party_replies,
  supplier_statements, supplier_statement_reviews, supplier_statement_decisions, supplier_review_captures,
  supplier_review_handoffs, supplier_fee_cases, supplier_fee_case_events,
  procurement_discovery_pages, supplier_procurement_requests, supplier_procurement_events,
  task_procurement_bindings, task_procurement_history, simulated_distribution_reviews TO at_pilot_api;
GRANT UPDATE (status,decided_by,decided_at) ON refund_requests TO at_pilot_api;
GRANT UPDATE (status,decided_by,decided_at) ON gateway_refund_requests TO at_pilot_api;
GRANT UPDATE (status,decided_by,decided_at) ON gateway_delivery_disputes TO at_pilot_api;
GRANT UPDATE ON gateway_investigation_work_items, supplier_fee_cases, operator_advisory_runs,
  operator_model_admissions, task_procurement_bindings TO at_pilot_api;
GRANT UPDATE (reserved) ON daily_spend TO at_pilot_api;
GRANT UPDATE (reserved) ON research_tasks TO at_pilot_api;
GRANT UPDATE (organization_id) ON agents TO at_pilot_api;
GRANT UPDATE (identity_kind) ON work_item_operators TO at_pilot_api;
GRANT UPDATE (id) ON services TO at_pilot_api;
GRANT UPDATE (id) ON supplier_procurement_requests TO at_pilot_api;
GRANT UPDATE (task_id) ON task_services TO at_pilot_api;
GRANT UPDATE (task_id) ON gateway_task_grants TO at_pilot_api;
GRANT UPDATE (intent_id) ON payment_journal TO at_pilot_api;
GRANT UPDATE (request_id) ON gateway_payment_journal TO at_pilot_api;

GRANT SELECT ON gateway_demo_purchases, research_tasks, daily_spend, gateway_payment_journal,
  gateway_payment_observations, audit_history, gateway_worker_health, operator_recovery_applications TO at_pilot_gateway;
GRANT INSERT ON gateway_payment_observations, gateway_payment_journal, audit_history, gateway_worker_health TO at_pilot_gateway;
GRANT UPDATE (budget_status, reconcile_after, reconcile_review_at, reconcile_attempts) ON gateway_demo_purchases TO at_pilot_gateway;
GRANT UPDATE (reserved,spent) ON research_tasks TO at_pilot_gateway;
GRANT UPDATE (reserved,spent) ON daily_spend TO at_pilot_gateway;
GRANT UPDATE ON gateway_worker_health TO at_pilot_gateway;

GRANT SELECT ON gateway_demo_purchases, gateway_payment_journal, gateway_balance_discrepancies, gateway_case_events,
  gateway_reconciliation_cases, gateway_balance_heads, gateway_balance_cursors, gateway_balance_scans,
  gateway_balance_blocks, gateway_balance_events, gateway_balance_evidence, gateway_worker_health,
  operator_recovery_applications TO at_pilot_balance;
GRANT INSERT ON gateway_balance_discrepancies, gateway_case_events, gateway_reconciliation_cases,
  gateway_balance_heads, gateway_balance_cursors, gateway_balance_scans, gateway_balance_blocks,
  gateway_balance_events, gateway_balance_evidence, gateway_worker_health TO at_pilot_balance;
GRANT UPDATE ON gateway_worker_health, gateway_balance_discrepancies, gateway_reconciliation_cases,
  gateway_balance_heads, gateway_balance_cursors, gateway_balance_scans TO at_pilot_balance;
GRANT SELECT, INSERT ON supplier_agreement_attachments TO at_pilot_api;
