-- Bound the quantity-evidence image before materializing JSON across a billing period.
ALTER TABLE supplier_quantity_readings ADD COLUMN segment_count integer
  GENERATED ALWAYS AS (jsonb_array_length(entries)) STORED;
