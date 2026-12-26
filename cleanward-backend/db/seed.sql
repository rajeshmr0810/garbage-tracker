-- CleanWard PRD v2 — PostgreSQL Demo Seed Data
-- Note: Demo admin password is "cleanward2026" and demo driver PIN is "1234".
-- In production, replace password_hash / pin_hash with scrypt hashes generated via src/utils/crypto.js.

INSERT INTO vehicles (id, reg, type, status, fuel_pct, assigned_route_id) VALUES
  ('v1', 'KA-01-G-4021', 'Compactor (3.5T)',   'active',  74, NULL),
  ('v2', 'KA-01-G-4058', 'Auto Tipper (1.5T)', 'active',  58, NULL),
  ('v3', 'KA-01-G-4099', 'Standby Compactor',  'standby', 92, NULL),
  ('v4', 'KA-01-G-4112', 'Standby Tipper',     'standby', 85, NULL)
ON CONFLICT (id) DO NOTHING;

INSERT INTO routes (id, name, ward, vehicle_id, driver_id, start_scheduled) VALUES
  ('r1', 'Route 14-A · Jayanagar East', 'Ward 14', 'v1', NULL, '07:00'),
  ('r2', 'Route 15-B · Basavanagudi',   'Ward 15', 'v2', NULL, '07:10')
ON CONFLICT (id) DO NOTHING;

UPDATE vehicles SET assigned_route_id = 'r1' WHERE id = 'v1';
UPDATE vehicles SET assigned_route_id = 'r2' WHERE id = 'v2';

INSERT INTO areas (id, ward, name, street, households, route_id, stop_order, scheduled_time, geofence_radius, map_x, map_y, lat, lng) VALUES
  ('a1', 'Ward 14', 'Madhavan Park North',    '1st Main, 4th Cross',          185, 'r1', 1, '07:10',  90, 120, 120, 12.9362, 77.5831),
  ('a2', 'Ward 14', 'South End Circle',       'Diagonal Rd & 9th Cross',      240, 'r1', 2, '07:25', 110, 255, 105, 12.9348, 77.5802),
  ('a3', 'Ward 14', 'Jayanagar East Block 3', '11th Main & Elephant Rock Rd', 310, 'r1', 3, '07:45', 100, 375, 165, 12.9301, 77.5855),
  ('a4', 'Ward 14', 'Tilak Nagar Market',     '28th Cross & Market Lane',     270, 'r1', 4, '08:05', 120, 495, 125, 12.9275, 77.5908),
  ('a5', 'Ward 14', 'Ashoka Pillar Layout',   '2nd Block East End',           210, 'r1', 5, '08:25',  95, 560, 245, 12.9252, 77.5869),
  ('a6', 'Ward 14', 'Byrasandra Tank Rd',     '6th Cross Lake Side',          165, 'r1', 6, '08:45',  85, 410, 290, 12.9228, 77.5822),
  ('a7', 'Ward 15', 'Basavanagudi DVG Rd',    'DVG Rd & Gandhi Bazaar',       290, 'r2', 1, '07:15', 100, 115, 255, 12.9412, 77.5718),
  ('a8', 'Ward 15', 'Bugle Rock Enclave',     'Bull Temple Rd',               205, 'r2', 2, '07:40', 125, 225, 295, 12.9429, 77.5684),
  ('a9', 'Ward 15', 'NR Colony West',         '5th Main & Park View',         230, 'r2', 3, '08:05',  95, 300, 225, 12.9384, 77.5661)
ON CONFLICT (id) DO NOTHING;

INSERT INTO notices (id, type, ward, title, message, active, created_by) VALUES
  ('n1', 'delay', 'Ward 14', 'Minor Delay (+8 min) on Route 14-A',
   'Slow traffic near South End Circle signal. Vehicle KA-01-G-4021 is active and moving towards Block 3.',
   TRUE, 'admin@ward14.gov.in'),
  ('n2', 'holiday', 'All Wards', 'Holiday Schedule · Republic Day (Jan 26)',
   'Regular doorstep pickup is paused on Jan 26. Wet & dry waste collection will resume on Jan 27 at regular morning timings.',
   TRUE, 'officer@municipal.gov.in')
ON CONFLICT (id) DO NOTHING;

INSERT INTO audit_log (id, actor, role, category, target, detail) VALUES
  ('AUD-INIT-1', 'officer@municipal.gov.in', 'senior_officer', 'Schedule', 'Ward 14 · Route 14-A',
   'Approved geofence auto-complete radii (85m–120m per street)'),
  ('AUD-INIT-2', 'admin@ward14.gov.in', 'ward_admin', 'Complaint', 'CMP-2041',
   'Assigned to Rajesh K. (KA-01-G-4021) — return loop pickup'),
  ('AUD-INIT-3', 'admin@ward14.gov.in', 'ward_admin', 'Notice', 'n1 · Ward 14',
   'Published delay advisory (+8 min) on Route 14-A')
ON CONFLICT (id) DO NOTHING;
