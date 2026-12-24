-- T47. Only for the disposable, clean database created by verify-demo.py.
-- 2 seed items + 998 test items. 365 deliveries, 9,635 pending requests.
\set ON_ERROR_STOP on
BEGIN;
-- Never backdate real opening entries if this test fixture is run by accident.
DO $$
BEGIN
    IF current_database() <> 'load' OR current_user <> 'demo_test'
        OR (SELECT count(*) FROM items) <> 2 OR EXISTS (SELECT FROM stock_requests)
        OR EXISTS (SELECT FROM stock_receipts) THEN
        RAISE EXCEPTION 'Expected verify-demo.py load on a fresh test database';
    END IF;
END $$;
SET LOCAL TIME ZONE 'Asia/Ho_Chi_Minh';
UPDATE audit_events SET occurred_at = current_date - 364 WHERE entity_type = 'OPENING';
UPDATE stock_movements SET posted_at = current_date - 364 WHERE kind = 'OPENING';
INSERT INTO items (sku, category_id, name, unit, on_hand, is_active, stock_version)
SELECT 'LOAD-' || n, (SELECT category_id FROM items WHERE sku='LY-SU'), 'Quà ' || n, 'Cái', 100, true, 1
FROM generate_series(1,998) n;
INSERT INTO suppliers (name,contact_name,is_active) VALUES ('Nguồn thử','Thử tải',true);
INSERT INTO stock_receipts (supplier_id,supplier_name,delivered_by,delivered_on,delivery_note,
    status,created_by_id,created_at,reviewed_by_id,reviewed_at,version,client_request_id)
SELECT 1,'Nguồn thử','Kho',current_date - n,'GN-' || n,'APPROVED',2,
    current_date - n,3,current_date - n,2,gen_random_uuid()
FROM generate_series(364,0,-1) n;
INSERT INTO stock_receipt_lines (receipt_id,sku,document_quantity,received_quantity,accepted_quantity,damaged_quantity,item_name,unit)
SELECT (n-1)%365+1,'LOAD-' || n,100,100,100,0,'Quà ' || n,'Cái' FROM generate_series(1,998) n;
INSERT INTO audit_events (entity_type,entity_key,action,actor_id,occurred_at,old_status,new_status)
SELECT 'STOCK_RECEIPT',id::text,'APPROVE',reviewed_by_id,reviewed_at,'PENDING','APPROVED' FROM stock_receipts;
INSERT INTO stock_movements (audit_event_id,source_type,source_id,sku,kind,quantity_delta,reserved_delta,posted_at,actor_id)
SELECT e.id,e.entity_type,l.receipt_id,l.sku,'RECEIPT',l.accepted_quantity,0,e.occurred_at,e.actor_id
FROM stock_receipt_lines l JOIN audit_events e ON e.entity_type='STOCK_RECEIPT' AND e.entity_key=l.receipt_id::text;
INSERT INTO stock_requests (requester_id,created_by_id,created_at,department,receiver,purpose,needed_on,client_request_id)
SELECT 1,1,now(),'Kho','Người nhận','Đo tải ' || n,current_date,gen_random_uuid()
FROM generate_series(1,9635) n;
-- The 20 sessions each use their own sequence of SKUs. 980 is divisible by 20.
INSERT INTO stock_request_lines (request_id,sku,quantity,available_at_creation,item_name,unit)
SELECT r.id,i.sku,1,i.on_hand,i.name,i.unit
FROM stock_requests r JOIN items i ON i.sku='LOAD-' || ((r.id-1)%980+1);
INSERT INTO audit_events (entity_type,entity_key,action,actor_id,occurred_at,new_status)
SELECT 'STOCK_REQUEST',id::text,'CREATE',created_by_id,created_at,'PENDING' FROM stock_requests;
COMMIT;
ANALYZE;
