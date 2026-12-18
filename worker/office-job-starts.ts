import type { Database } from "./team-registry";

export function recordFirstJobStart(db: Database, jobId: string, startedAt: number) {
  // Batch after the guarded transition so a stale runner cannot record a start.
  return db.prepare("INSERT INTO office_job_starts(job_id,started_at) SELECT ?,? WHERE changes()=1"
    + " ON CONFLICT(job_id) DO NOTHING").bind(jobId, startedAt);
}
