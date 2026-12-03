ALTER TABLE external_opportunity_collection ADD COLUMN IF NOT EXISTS auto_approval BOOLEAN NOT NULL DEFAULT FALSE;
