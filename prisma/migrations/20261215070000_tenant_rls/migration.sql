-- Row-level security as a second lock under the data layer. See src/lib/db.ts.
--
-- A role, hired_tenant, that the app assumes for the length of one query when
-- it is acting for one person, and a policy on every table with a "userId"
-- column that lets that role see and write only the rows whose userId matches
-- the hired.user_id setting. The tables' owner (the app's own role) is not
-- subject to the policies, so everything outside a tenant runs as before.
--
-- Every step is guarded: a host whose database user may not create roles or
-- grant them keeps working with the second lock simply absent, and the app
-- notices that on its own (tenantReady in db.ts). Nothing here can fail a boot.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hired_tenant') THEN
    CREATE ROLE hired_tenant NOLOGIN;
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'hired_tenant was not created (no CREATEROLE); row-level security stays off.';
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hired_tenant') THEN
    EXECUTE format('GRANT hired_tenant TO %I', current_user);
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO hired_tenant', current_schema());
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO hired_tenant', current_schema());
    EXECUTE format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA %I TO hired_tenant', current_schema());
    -- Tables a later migration creates are granted too. Their policies come from
    -- hired_apply_tenant_policies() below, which the app runs at boot.
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO hired_tenant', current_schema());
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT USAGE, SELECT ON SEQUENCES TO hired_tenant', current_schema());
  END IF;
EXCEPTION WHEN insufficient_privilege OR invalid_grant_operation THEN
  RAISE NOTICE 'hired_tenant could not be granted; row-level security stays off.';
END
$$;

-- The policies themselves, as a function rather than a one-off block, because
-- a table a later migration adds needs one too and nobody should have to
-- remember that. The app calls it at every boot (src/lib/bootstrap.ts), after
-- the migrations, so a new table with a "userId" column is covered by the
-- next start. Idempotent: it replaces what it finds.
CREATE OR REPLACE FUNCTION hired_apply_tenant_policies() RETURNS integer
LANGUAGE plpgsql AS $fn$
DECLARE
  t record;
  n integer := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hired_tenant') THEN
    RETURN 0;
  END IF;
  FOR t IN
    SELECT c.table_name
    FROM information_schema.columns c
    JOIN information_schema.tables tb ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name
    WHERE c.table_schema = current_schema() AND c.column_name = 'userId' AND tb.table_type = 'BASE TABLE'
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t.table_name);
    EXECUTE format('DROP POLICY IF EXISTS hired_tenant_rows ON %I', t.table_name);
    EXECUTE format(
      'CREATE POLICY hired_tenant_rows ON %I TO hired_tenant USING ("userId" = current_setting(''hired.user_id'', true)) WITH CHECK ("userId" = current_setting(''hired.user_id'', true))',
      t.table_name
    );
    n := n + 1;
  END LOOP;
  RETURN n;
END
$fn$;

SELECT hired_apply_tenant_policies();
