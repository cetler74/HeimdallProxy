-- HeimdallProxy Database Setup
-- Run as a Postgres superuser or role with CREATEDB.
-- Usage: psql -U postgres -f 00_create_database.sql

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'heimdallproxy_db') THEN
    CREATE DATABASE heimdallproxy_db
      WITH ENCODING = 'UTF8'
           LC_COLLATE = 'en_US.UTF-8'
           LC_CTYPE = 'en_US.UTF-8'
           TEMPLATE = template0;
  END IF;
END
$$;

-- Connect to heimdallproxy_db before running 01_schema.sql:
-- \c heimdallproxy_db
