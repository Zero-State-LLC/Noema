// Use the public event clock so polling and reopening a room cannot restart a cue.
export function movePulse(occurredAt, now) {
  const age = now - occurredAt;
  if (!Number.isFinite(occurredAt) || !(age >= 0 && age < 6000)) return 0;
  return Math.sin(Math.PI * age / 3000) ** 2 * (1 - age / 8000);
}

export function replayClock(occurredAt) {
  if (!Number.isFinite(occurredAt)) return "";
  const time = new Date(occurredAt);
  return Number.isFinite(time.getTime()) ? time.toISOString().slice(11, 19) + " UTC" : "";
}
