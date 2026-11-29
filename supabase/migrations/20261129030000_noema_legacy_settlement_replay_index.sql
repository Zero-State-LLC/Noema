-- Support legacy receipt replay without scanning the complete settled ledger.
-- Keep historical migrations unchanged. Sequence is the replay aggregation order.
CREATE INDEX IF NOT EXISTS idx_noema_settled_settlement_world_seq
  ON public.noema_settled_events (settlement_id, world_id, sequence);
