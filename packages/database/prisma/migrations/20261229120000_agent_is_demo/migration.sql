-- Marks the shared read-only demo agent (demo@cncrealtygroup.com).
ALTER TABLE "Agent" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
