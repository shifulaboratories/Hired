-- The everyday tool set, and what a new connection is created with. Existing
-- connections keep the scope they have; the column default stays FULL and the
-- app sets STARTER explicitly when it creates a row.
ALTER TYPE "McpScope" ADD VALUE 'STARTER' AFTER 'FULL';
