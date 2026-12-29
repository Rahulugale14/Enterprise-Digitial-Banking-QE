INSERT INTO roles (name) VALUES ('CUSTOMER'),('ADMIN'),('AUDITOR'),('RELATIONSHIP_MANAGER') ON CONFLICT DO NOTHING;
INSERT INTO accounts (account_number, account_type, is_system, ifsc) VALUES
  ('SYSTEMCASH','SYSTEM',TRUE,'EDBL0000000'),('SYSTEMFD','SYSTEM',TRUE,'EDBL0000000'),
  ('SYSTEMLOAN','SYSTEM',TRUE,'EDBL0000000'),('SYSTEMCLEARING','SYSTEM',TRUE,'EDBL0000000'),
  ('SYSTEMEXTERNAL','SYSTEM',TRUE,'EDBL0000000'),('SYSTEMCARD','SYSTEM',TRUE,'EDBL0000000')
ON CONFLICT (account_number) DO NOTHING;
-- Staff users are created by the application seed (password hashing happens in app code, never in SQL files).
