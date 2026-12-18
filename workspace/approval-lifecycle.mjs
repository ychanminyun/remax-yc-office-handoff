// HQ and team views address the same approval by its original team ID.
export const defaultRetention = {move:{amount:1,unit:"week"},purge:{amount:1,unit:"month"}};
export function deadline(start, rule) {
  if (!Number.isFinite(start) || !rule || !Number.isInteger(rule.amount) || rule.amount < 1 || rule.amount > 365 || !["day","week","month"].includes(rule.unit)) return Infinity;
  const d=new Date(start);
  if (rule.unit === "month") {
    const day=d.getDate();
    d.setDate(1); d.setMonth(d.getMonth()+rule.amount);
    const last=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();
    d.setDate(Math.min(day,last));
  } else d.setDate(d.getDate()+rule.amount*(rule.unit==="week"?7:1));
  return d.getTime();
}
export function expireApproval(record, policy, now) {
  let next=record;
  if (record.status==="canceled") {
    const at=deadline(record.since,policy.move);
    if (at<=now) next={status:"trash",since:at,sent:false};
  }
  if (next.status==="trash" && deadline(next.since,policy.purge)<=now) return {status:"deleted"};
  return next;
}
