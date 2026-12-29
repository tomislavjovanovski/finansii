#!/bin/sh
# Creates a separate database for integration tests so they never touch real data.
# Runs only on first initialization of the data volume.
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<-EOSQL
  CREATE DATABASE finansii_test OWNER "$POSTGRES_USER";
EOSQL
