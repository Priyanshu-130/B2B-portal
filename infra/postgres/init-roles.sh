#!/bin/sh
set -eu

# Creates separate non-superuser runtime & migration roles on initial PostgreSQL bootstrap.
# Runtime role (b2b_runtime) has NOSUPERUSER NOBYPASSRLS and inherits b2b_app_user
# so PostgreSQL FORCE ROW LEVEL SECURITY is always enforced at runtime.

: "${POSTGRES_DB:=b2b_wholesale}"
: "${B2B_RUNTIME_DB_USER:=b2b_runtime}"
: "${B2B_RUNTIME_DB_PASSWORD:?Set B2B_RUNTIME_DB_PASSWORD in environment}"
: "${B2B_MIGRATOR_DB_USER:=b2b_migrator}"
: "${B2B_MIGRATOR_DB_PASSWORD:?Set B2B_MIGRATOR_DB_PASSWORD in environment}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
  DO \$\$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'b2b_app_user') THEN
      CREATE ROLE b2b_app_user NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${B2B_MIGRATOR_DB_USER}') THEN
      EXECUTE format(
        'CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L',
        '${B2B_MIGRATOR_DB_USER}',
        '${B2B_MIGRATOR_DB_PASSWORD}'
      );
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${B2B_RUNTIME_DB_USER}') THEN
      EXECUTE format(
        'CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L IN ROLE b2b_app_user',
        '${B2B_RUNTIME_DB_USER}',
        '${B2B_RUNTIME_DB_PASSWORD}'
      );
    END IF;
  END
  \$\$;

  GRANT CONNECT, CREATE ON DATABASE "${POSTGRES_DB}" TO "${B2B_MIGRATOR_DB_USER}";
  GRANT USAGE, CREATE ON SCHEMA public TO "${B2B_MIGRATOR_DB_USER}";
  GRANT CONNECT ON DATABASE "${POSTGRES_DB}" TO "${B2B_RUNTIME_DB_USER}";
  GRANT USAGE ON SCHEMA public TO "${B2B_RUNTIME_DB_USER}";
  GRANT b2b_app_user TO "${B2B_RUNTIME_DB_USER}";
EOSQL
