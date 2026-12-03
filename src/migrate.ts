import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { Pool } from 'pg';
import { transaction } from './db.js';

export const migrationFiles = [
  '001_init.sql',
  '002_quote_worker.sql',
  '003_settlement.sql',
  '004_payment_ledger.sql',
  '005_reconciliation.sql',
  '006_payment_refunds.sql',
  '007_merchant_delivery.sql',
  '008_refund_authorizations.sql',
  '009_refund_requests.sql',
  '010_finance_refund_jobs.sql',
  '011_gateway_demo_purchases.sql',
  '012_gateway_demo_deliveries.sql',
  '013_gateway_payment_observations.sql',
  '014_gateway_task_accounting.sql',
  '015_gateway_background_reconciliation.sql',
  '016_gateway_operations_observations.sql',
  '017_wallet_funding.sql',
  '018_audit_history.sql',
  '019_gateway_refunds.sql',
  '020_gateway_purchase_network.sql',
  '021_gateway_merchants.sql',
  '022_gateway_delivery_disputes.sql',
  '023_audit_hash_chain.sql',
  '024_delivery_commitment.sql',
  '025_merchant_recipient_change.sql',
  '026_refund_submission_intent.sql',
  '027_refund_journal_account.sql',
  '028_balance_scan.sql',
  '029_dispute_refund_states.sql',
  '030_merchant_recipient_version.sql',
  '031_legacy_dispute_upgrade.sql',
  '032_grant_recipient_approval.sql',
  '033_triage_review_snapshots.sql',
  '034_reconciliation_cases.sql',
  '035_gateway_signing_boundary.sql',
  '036_gateway_investigation_runs.sql',
  '037_gateway_balance_evidence.sql',
  '038_balance_evidence_lookup.sql',
  '039_gateway_case_packets.sql',
  '040_gateway_case_packet_lineage.sql',
  '041_investigation_checkpoints.sql',
  '042_investigation_queue.sql',
  '043_payment_investigation_work_items.sql',
  '044_work_item_operators.sql',
  '045_work_item_organizations.sql',
  '046_operator_access_denials.sql',
  '047_work_item_investigation_types.sql',
  '048_supplier_billing.sql',
  '049_model_admission_and_advisory_runs.sql',
  '050_procurement_intake.sql',
  '051_conditional_supplier_terms.sql',
  '052_supplier_case_handoff.sql',
  '053_supplier_capture_history.sql',
  '054_advisory_attempt_evidence.sql',
  '055_simulated_distributions.sql',
  '056_work_item_model_fallback.sql',
  '057_operator_case_assignment.sql',
  '058_operator_capacity_audit.sql',
  '059_operator_service_credentials.sql',
  '060_supplier_party_replies.sql',
  '061_supplier_agreement_sources.sql',
  '062_import_prior_fee_escalations.sql',
  '063_compare_refund_networks.sql',
  '064_supplier_review_handoffs.sql',
  '065_restricted_handoff_reader.sql',
  '066_quantity_metered_billing.sql',
  '067_meter_review_capacity.sql',
  '068_identity_recovery_checkpoints.sql',
  '069_pilot_lock_permissions.sql',
  '070_supplier_source_documents.sql',
  '071_supplier_statement_revisions.sql',
  '072_supplier_investigation_profile.sql',
  '073_named_refund_review.sql',
  '074_supplier_handoff_lineage.sql',
  '075_supplier_agreement_attachments.sql',
  '076_supplier_withdrawn_disputes.sql',
] as const;
export const schemaVersion = migrationFiles.length;

export async function migrate(pool: Pool) {
  await transaction(pool, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(745313)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY)');
    for (const [index, file] of migrationFiles.entries()) {
      const version = index + 1;
      const { rowCount } = await client.query('SELECT 1 FROM schema_migrations WHERE version = $1', [version]);
      if (rowCount === 0) {
        const sql = await readFile(new URL(`../../db/${file}`, import.meta.url), 'utf8');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations VALUES ($1)', [version]);
      }
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await migrate(pool);
  } finally {
    await pool.end();
  }
}
