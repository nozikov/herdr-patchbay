const CANNOT_START = /cannot run/;
const BASE_BUSY = /database is (locked|busy)/;
const SIGNAL_CODES_FROM = 129;

const wasStopped = (r) => r?.code >= SIGNAL_CODES_FROM || BASE_BUSY.test(r?.stderr ?? "");

export function watchedRun(run) {
  const seen = { failed: false };
  const job = async (...call) => {
    try {
      const r = await run(...call);
      if (wasStopped(r)) seen.failed = true;
      return r;
    } catch (e) {
      if (!CANNOT_START.test(e?.message ?? "")) seen.failed = true;
      throw e;
    }
  };
  return { job, seen };
}
