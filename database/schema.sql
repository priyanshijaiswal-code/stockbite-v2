-- ==========================================================
-- STOCKBITE V2: COMPLETE PANTRY, FRIDGE & FREEZER SCHEMA
-- Run once in Supabase SQL Editor
-- ==========================================================

-- 1. Inventory Items (with storage zone, expiry date, unit cost)
CREATE TABLE IF NOT EXISTS inventory_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku VARCHAR(20) UNIQUE NOT NULL,
  name VARCHAR(120) NOT NULL,
  category VARCHAR(50) NOT NULL,              -- Produce, Dairy, Meat & Poultry, Bakery, Pantry, Beverages
  storage_zone VARCHAR(20) NOT NULL,          -- Pantry, Fridge, Freezer
  quantity DECIMAL(10,2) NOT NULL CHECK (quantity >= 0),
  par_level DECIMAL(10,2) NOT NULL CHECK (par_level > 0),
  safety_threshold DECIMAL(10,2) NOT NULL CHECK (safety_threshold >= 0),
  unit VARCHAR(20) NOT NULL,                  -- kg, L, pcs, packs, jars
  unit_cost DECIMAL(10,2) NOT NULL DEFAULT 0, -- Cost per unit (INR or USD)
  expiry_date DATE,
  supplier_name VARCHAR(100) DEFAULT 'Local Wholesale',
  notes TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Activity & Waste Audit Log
CREATE TABLE IF NOT EXISTS inventory_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_sku VARCHAR(20) REFERENCES inventory_items(sku) ON DELETE SET NULL,
  item_name VARCHAR(120) NOT NULL,
  action_type VARCHAR(20) NOT NULL,           -- RESTOCK, USE, WASTE, EXPIRED, ADD, DELETE
  delta_qty DECIMAL(10,2) NOT NULL,
  cost_impact DECIMAL(10,2) NOT NULL DEFAULT 0,
  reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Meal / Prep Plans
CREATE TABLE IF NOT EXISTS meal_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meal_slot VARCHAR(20) NOT NULL,             -- Breakfast, Lunch, Dinner, Prep
  title VARCHAR(120) NOT NULL,
  ingredients_summary TEXT NOT NULL,
  servings INT NOT NULL DEFAULT 1,
  planned_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Notes & Reminders
CREATE TABLE IF NOT EXISTS kitchen_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(120) NOT NULL,
  body TEXT NOT NULL,
  tag VARCHAR(30) DEFAULT 'Storage Tip',      -- Storage Tip, Reminder, Supplier
  is_done BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==========================================================
-- ATOMIC RPC FUNCTION (Safe concurrent stock adjustments)
-- ==========================================================
CREATE OR REPLACE FUNCTION adjust_inventory_atomic(
  p_sku VARCHAR,
  p_delta DECIMAL,
  p_action_type VARCHAR,
  p_reason TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_item inventory_items%ROWTYPE;
  v_new_qty DECIMAL;
  v_cost DECIMAL;
BEGIN
  SELECT * INTO v_item FROM inventory_items WHERE sku = p_sku FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'ITEM_NOT_FOUND');
  END IF;

  v_new_qty := v_item.quantity + p_delta;
  IF v_new_qty < 0 THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'INSUFFICIENT_STOCK',
      'available', v_item.quantity
    );
  END IF;

  UPDATE inventory_items
  SET quantity = v_new_qty, updated_at = NOW()
  WHERE sku = p_sku;

  v_cost := ABS(p_delta) * v_item.unit_cost;

  INSERT INTO inventory_logs (item_sku, item_name, action_type, delta_qty, cost_impact, reason)
  VALUES (v_item.sku, v_item.name, p_action_type, p_delta, v_cost, p_reason);

  RETURN jsonb_build_object(
    'success', true,
    'sku', p_sku,
    'new_quantity', v_new_qty
  );
END;
$$;

-- ==========================================================
-- SEED REALISTIC KITCHEN / CAFE DATA
-- ==========================================================
INSERT INTO inventory_items
  (sku, name, category, storage_zone, quantity, par_level, safety_threshold, unit, unit_cost, expiry_date, supplier_name, notes)
VALUES
  ('K-001', 'Whole Milk',          'Dairy',          'Fridge',  12, 20,  6, 'L',     62,  CURRENT_DATE + 2,  'Amul Fresh Dairy',   'Keep on middle shelf, not door.'),
  ('K-002', 'Chicken Breast',      'Meat & Poultry', 'Fridge',   4, 15,  5, 'kg',   280,  CURRENT_DATE + 1,  'FreshCut Poultry',   'Use first for grilled lunch prep.'),
  ('K-003', 'Fresh Strawberries',  'Produce',        'Fridge',   2,  6,  2, 'packs',140,  CURRENT_DATE + 1,  'GreenValley Farms',  'Store unwashed in breathable box.'),
  ('K-004', 'Cheddar Cheese',      'Dairy',          'Fridge',   1,  8,  3, 'kg',   520,  CURRENT_DATE - 1,  'Amul Fresh Dairy',   'EXPIRED — inspect & discard.'),
  ('K-005', 'Brioche Buns',        'Bakery',         'Pantry',  40, 80, 20, 'pcs',   12,  CURRENT_DATE + 4,  'Artisan Bakehouse',  'Keep sealed away from sunlight.'),
  ('K-006', 'All-Purpose Flour',   'Pantry',         'Pantry',  18, 25,  8, 'kg',    48,  CURRENT_DATE + 90, 'Metro Wholesale',    'Store in airtight steel bin.'),
  ('K-007', 'Olive & Cooking Oil', 'Pantry',         'Pantry',   5, 15,  5, 'L',    185,  CURRENT_DATE + 120,'Metro Wholesale',    'Reorder before weekend rush.'),
  ('K-008', 'Frozen French Fries', 'Produce',        'Freezer', 14, 24,  8, 'kg',   145,  CURRENT_DATE + 45, 'ColdChain Foods',    'Keep freezer at -18°C.'),
  ('K-009', 'Beef Patties (4oz)',  'Meat & Poultry', 'Freezer', 28, 60, 20, 'pcs',   65,  CURRENT_DATE + 30, 'FreshCut Poultry',   'Thaw overnight in chiller.'),
  ('K-010', 'Vine Tomatoes',       'Produce',        'Pantry',   9, 12,  4, 'kg',    45,  CURRENT_DATE + 3,  'GreenValley Farms',  'Best kept at room temp for flavor.')
ON CONFLICT (sku) DO NOTHING;

INSERT INTO meal_plans (meal_slot, title, ingredients_summary, servings)
VALUES
  ('Breakfast', 'Oatmeal & Berry Bowls',  'Uses Whole Milk, Fresh Strawberries', 12),
  ('Lunch',     'Grilled Chicken Salad',  'Uses Chicken Breast, Vine Tomatoes',  20),
  ('Dinner',    'Classic Smash Burgers',  'Uses Beef Patties, Brioche Buns, Fries', 25)
ON CONFLICT DO NOTHING;

INSERT INTO kitchen_notes (title, body, tag)
VALUES
  ('Milk & Dairy Check', 'Always rotate older cartons to the front (FIFO rule) every morning at 8:00 AM.', 'Storage Tip'),
  ('Weekend Supplier Cutoff', 'Call Metro Wholesale before Thursday 5 PM for Friday oil & flour delivery.', 'Supplier'),
  ('Discard Expired Cheese', 'Check Fridge Shelf 2 for expired Cheddar batch and log as waste.', 'Reminder')
ON CONFLICT DO NOTHING;

-- Enable Realtime & RLS
ALTER PUBLICATION supabase_realtime ADD TABLE inventory_items;
ALTER TABLE inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE kitchen_notes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read inventory" ON inventory_items FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Public read logs" ON inventory_logs FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Public read meals" ON meal_plans FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Public read notes" ON kitchen_notes FOR SELECT TO anon, authenticated USING (true);

REVOKE EXECUTE ON FUNCTION adjust_inventory_atomic(VARCHAR, DECIMAL, VARCHAR, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION adjust_inventory_atomic(VARCHAR, DECIMAL, VARCHAR, TEXT) TO service_role;
