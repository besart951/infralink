import type { PoolClient } from "pg";
import type request from "supertest";
import { setTimeout as sleep } from "node:timers/promises";
import { expect } from "vite-plus/test";

/** Gibt die zweite Transaktion erst frei, wenn PostgreSQL die Sperre tatsächlich beobachtet. */
export async function waitForConcurrentWrite(lock: PoolClient, pending: request.Test) {
  let finished = false;
  const response = pending.then((result) => {
    finished = true;
    return result;
  });
  let waited = false;
  const end = Date.now() + 5000;
  while (!finished && Date.now() < end) {
    const result = await lock.query<{ blocked: boolean }>(
      "select exists(select from pg_stat_activity where pg_backend_pid()=any(pg_blocking_pids(pid))) as blocked",
    );
    if (result.rows[0]?.blocked) {
      waited = true;
      break;
    }
    await sleep(20);
  }
  await lock.query("commit");
  const result = await response;
  expect(waited).toBe(true);
  return result;
}
