ALTER TABLE gateway_investigation_work_items
  DROP CONSTRAINT gateway_investigation_work_items_incident_check,
  ADD CHECK (incident IN ('payment-timeout','missing-delivery','amount-mismatch',
    'recipient-mismatch','refund-disputed','balance-discrepancy'));
