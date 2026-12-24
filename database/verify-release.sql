-- W6-S / M7. Run with psql after migration and bootstrap, and again on the restored copy.
-- One read snapshot. Report legacy rows for manual review, never invent their missing data.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;

SELECT count(*) AS legacy_receipts_to_review FROM stock_receipts
WHERE supplier_id IS NULL OR delivered_by IS NULL OR delivered_on IS NULL;

-- D04: pending stocktakes created before the confirmation field must be returned for a recount.
-- Keep historical approvals intact and let managers resolve open documents after the upgrade.
SELECT count(*) AS pending_stocktakes_to_recount
FROM stocktakes s
WHERE s.status = 'PENDING' AND EXISTS (
    SELECT FROM stocktake_lines l WHERE l.stocktake_id = s.id AND l.all_locations_counted IS NOT TRUE
      AND (l.counted_quantity <> l.book_quantity OR l.proposed_quantity <> l.book_quantity)
);

DO $$
DECLARE
    missing text;
BEGIN
    IF (SELECT count(*) FROM audit_events
        WHERE entity_type = 'OPENING' AND entity_key = '1' AND action = 'OPENING') <> 1 THEN
        RAISE EXCEPTION 'Expected one warehouse opening event';
    END IF;

    -- Validate the FK targets added by M4 through M6, including databases upgraded in place.
    SELECT string_agg(t || '.' || col, ', ') INTO missing
    FROM (VALUES ('stock_receipts','supplier_id','suppliers'), ('stocktake_lines','stocktake_id','stocktakes'),
                 ('stocktake_lines','sku','items'), ('stock_movements','sku','items'),
                 ('stock_movements','audit_event_id','audit_events')) AS required(t,col,target)
    WHERE NOT EXISTS (
        SELECT FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.conrelid = to_regclass(t) AND c.confrelid = to_regclass(target) AND c.contype = 'f'
          AND c.convalidated AND a.attname = col);
    IF missing IS NOT NULL THEN RAISE EXCEPTION 'Missing or unvalidated foreign keys: %', missing; END IF;

    IF NOT EXISTS (
        SELECT FROM pg_index i
        WHERE i.indrelid = 'stock_movements'::regclass AND i.indisvalid AND i.indisunique AND i.indpred IS NULL
          AND (SELECT array_agg(a.attname::text ORDER BY k.pos)
               FROM unnest(i.indkey) WITH ORDINALITY k(num,pos)
               JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.num)
              = ARRAY['source_type','source_id','sku','kind']
    ) THEN RAISE EXCEPTION 'Missing unique index for stock postings'; END IF;

    IF EXISTS (SELECT FROM stock_receipts WHERE client_request_id IS NOT NULL AND
        (supplier_id IS NULL OR delivered_on IS NULL OR nullif(btrim(delivered_by), '') IS NULL)) THEN
        RAISE EXCEPTION 'A new receipt is missing supplier or delivery details';
    END IF;

    WITH ledger AS (SELECT sku, sum(quantity_delta) AS qty, sum(reserved_delta) AS held
                    FROM stock_movements GROUP BY sku),
         approvals AS (SELECT l.sku, sum(l.quantity) AS held FROM stock_requests r
                       JOIN stock_request_lines l ON l.request_id = r.id WHERE r.status = 'APPROVED' GROUP BY l.sku)
    SELECT string_agg(i.sku, ', ' ORDER BY i.sku) INTO missing
    FROM items i LEFT JOIN ledger m USING (sku) LEFT JOIN approvals p USING (sku)
    WHERE i.on_hand <> coalesce(m.qty, 0) OR i.reserved <> coalesce(m.held, 0) OR i.reserved <> coalesce(p.held, 0);
    IF missing IS NOT NULL THEN RAISE EXCEPTION 'Stock or reservation mismatch: %', missing; END IF;

    IF EXISTS (SELECT FROM stock_movements m JOIN audit_events a ON m.audit_event_id = a.id
        WHERE (m.source_type, m.source_id::text, m.actor_id, m.posted_at)
           IS DISTINCT FROM (a.entity_type, a.entity_key, a.actor_id, a.occurred_at)) THEN
        RAISE EXCEPTION 'Stock posting does not match its audit event';
    END IF;
END $$;

SELECT count(*) AS sku_count, coalesce(sum(on_hand), 0) AS on_hand, coalesce(sum(reserved), 0) AS reserved FROM items;
COMMIT;
