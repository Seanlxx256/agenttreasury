import { setTimeout as delay } from 'node:timers/promises';
import type { Pool } from 'pg';

export function recoveryCheckpointPin(value = process.env.OPERATOR_RECOVERY_REQUIRED_PIN) {
  if (value !== undefined && !/^[a-f0-9]{64}$/.test(value)) throw new Error('Invalid OPERATOR_RECOVERY_REQUIRED_PIN');
  return value;
}

export async function recoveryCheckpointMatches(pool: Pool, pin: string) {
  const { rows: [latest] } = await pool.query(
    'SELECT checkpoint_sha256 FROM operator_recovery_applications ORDER BY captured_at DESC,id DESC LIMIT 1');
  return latest?.checkpoint_sha256 === pin;
}

// During cutover, even claiming an item or writing a heartbeat changes restored state.
export async function admitWorkerCycle(pool: Pool, pin: string | undefined, signal: AbortSignal) {
  if (!pin) return !signal.aborted;
  let waiting = false;
  while (!signal.aborted) {
    if (await recoveryCheckpointMatches(pool, pin).catch(() => false)) {
      if (waiting) console.info(JSON.stringify({event:'worker_recovery_admitted'}));
      return !signal.aborted;
    }
    if (!waiting) console.info(JSON.stringify({event:'worker_waiting_for_identity_recovery'}));
    waiting = true;
    await delay(1000, undefined, {signal}).catch(() => {});
  }
  return false;
}
