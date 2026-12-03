-- Historical rows use either an SDK alias or an x402 chain identifier.
-- Keep a discrepant posting visible for investigation without crediting its amount.
CREATE VIEW gateway_purchase_refund_evidence AS
SELECT r.*, p.network AS purchase_network,
  CASE p.network WHEN 'arc' THEN 'eip155:5042' WHEN 'arcTestnet' THEN 'eip155:5042002' END AS expected_network,
  r.network IN (p.network,CASE p.network WHEN 'arc' THEN 'eip155:5042' WHEN 'arcTestnet' THEN 'eip155:5042002' END) AS matches_purchase
FROM gateway_payment_refunds r JOIN gateway_demo_purchases p ON p.request_id=r.request_id;
