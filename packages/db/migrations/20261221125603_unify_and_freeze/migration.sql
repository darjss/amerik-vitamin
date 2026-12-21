DO $$ BEGIN
ALTER TYPE shop.order_event_type ADD VALUE IF NOT EXISTS 'ready_to_pack';
ALTER TABLE shop.store_config
  ADD COLUMN IF NOT EXISTS auto_cancel_prepay_hours integer NOT NULL DEFAULT 24 CONSTRAINT auto_cancel_prepay_hours_positive CHECK (auto_cancel_prepay_hours > 0),
  ADD COLUMN IF NOT EXISTS sms_window_before_days integer NOT NULL DEFAULT 14 CONSTRAINT sms_window_before_days_positive CHECK (sms_window_before_days > 0),
  ADD COLUMN IF NOT EXISTS sms_window_after_minutes integer NOT NULL DEFAULT 10 CONSTRAINT sms_window_after_minutes_nonnegative CHECK (sms_window_after_minutes >= 0);
END $$;
