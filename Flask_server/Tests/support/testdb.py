"""Create, load and drop a throwaway PostgreSQL database for the integration tests.

The schema comes from the repository's schema.sql (a pg_dump of the real schema),
so the tests follow the schema as it is committed. Only DDL is used from it:
psql meta-commands, session SETs, ownership and grants are skipped, so the dump
loads on a plain local Postgres with any superuser.

Nothing here ever reads data from another database.
"""
import os
import re
import uuid
from pathlib import Path

import psycopg2
from psycopg2 import sql

REPO_ROOT = Path(__file__).resolve().parents[3]
SCHEMA_FILE = REPO_ROOT / "schema.sql"

LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


def server_settings():
	"""Connection settings for the throwaway Postgres server, from TEST_DB_* variables.

	Deliberately separate from the app's DB_* variables, so a .env that points
	at the real database can never be picked up by accident.
	"""
	settings = {
		"host": os.environ.get("TEST_DB_HOST", "127.0.0.1"),
		"port": int(os.environ.get("TEST_DB_PORT", "55432")),
		"user": os.environ.get("TEST_DB_USER", "postgres"),
		"password": os.environ.get("TEST_DB_PASSWORD", "postgres"),
		"sslmode": os.environ.get("TEST_DB_SSLMODE", "disable"),
	}
	if settings["host"] not in LOCAL_HOSTS and os.environ.get("TEST_DB_ALLOW_REMOTE") != "1":
		raise RuntimeError(
			f"Refusing to run integration tests against non-local host {settings['host']!r}. "
			"The tests create and drop databases. Set TEST_DB_ALLOW_REMOTE=1 only for a "
			"disposable server (for example a CI service container)."
		)
	return settings


def _connect(settings, dbname):
	return psycopg2.connect(dbname=dbname, connect_timeout=5, **settings)


def schema_statements(schema_file=SCHEMA_FILE):
	"""Yield the DDL statements of schema.sql that a fresh database needs."""
	lines = []
	for line in Path(schema_file).read_text(encoding="utf-8").splitlines():
		stripped = line.strip()
		if stripped.startswith("--") or stripped.startswith("\\"):
			continue
		lines.append(line)
	for statement in re.split(r";\s*\n", "\n".join(lines) + "\n"):
		statement = statement.strip().rstrip(";").strip()
		if not statement:
			continue
		upper = statement.upper()
		if (
			upper.startswith("SET ")
			or upper.startswith("SELECT PG_CATALOG.SET_CONFIG")
			or upper.startswith("GRANT ")
			or upper.startswith("ALTER DEFAULT PRIVILEGES")
			or " OWNER TO " in upper
		):
			continue
		yield statement


def create_test_database(settings):
	"""Create an empty database with a unique name and load the schema into it."""
	name = f"cubedraft_test_{uuid.uuid4().hex[:12]}"
	admin = _connect(settings, os.environ.get("TEST_DB_ADMIN_DB", "postgres"))
	admin.autocommit = True
	try:
		with admin.cursor() as cur:
			cur.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
	finally:
		admin.close()

	conn = _connect(settings, name)
	try:
		with conn, conn.cursor() as cur:
			for statement in schema_statements():
				cur.execute(statement)
	finally:
		conn.close()
	return name


def drop_test_database(settings, name):
	if not name.startswith("cubedraft_test_"):
		raise ValueError(f"Refusing to drop {name!r}: not a test database")
	admin = _connect(settings, os.environ.get("TEST_DB_ADMIN_DB", "postgres"))
	admin.autocommit = True
	try:
		with admin.cursor() as cur:
			cur.execute(sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(sql.Identifier(name)))
	finally:
		admin.close()


def connect(settings, name):
	return _connect(settings, name)
