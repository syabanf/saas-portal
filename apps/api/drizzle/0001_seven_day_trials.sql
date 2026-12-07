UPDATE plans
SET trial_days = 7
WHERE code IN ('agent-starter', 'agent-pro', 'erp-basic', 'erp-standard', 'erp-pro')
  AND trial_days = 14;
