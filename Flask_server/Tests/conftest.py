"""Fixtures for the Flask integration tests.

A session-wide fixture creates a fresh database on a throwaway Postgres server
(see run_flask_tests.ps1 in the repository root), loads schema.sql and the
made-up seed cube into it, and points the app's DB_* settings at it. The
database is dropped when the session ends. Each test runs in its own temporary
working directory (the API writes templates/draft<id>.json relative to it) and
the tables the API writes to are emptied after each test.
"""
import os
import sys
from pathlib import Path

import psycopg2
import pytest

FLASK_DIR = Path(__file__).resolve().parents[1]
if str(FLASK_DIR) not in sys.path:
	sys.path.insert(0, str(FLASK_DIR))

from Tests.support import seed, testdb  # noqa: E402

WRITTEN_TABLES = ["drafts", "picked_packs", "picked_commander_packs"]


@pytest.fixture(scope="session")
def db_settings():
	settings = testdb.server_settings()
	try:
		testdb.connect(settings, os.environ.get("TEST_DB_ADMIN_DB", "postgres")).close()
	except psycopg2.OperationalError as e:
		message = (
			f"No throwaway Postgres at {settings['host']}:{settings['port']} ({str(e).strip()}). "
			"Start one with run_flask_tests.ps1, or set TEST_DB_HOST/TEST_DB_PORT/TEST_DB_USER/TEST_DB_PASSWORD."
		)
		# CI sets TEST_DB_REQUIRED=1, so a missing database fails the run instead
		# of skipping every test and passing.
		if os.environ.get("TEST_DB_REQUIRED") == "1":
			pytest.fail(message, pytrace=False)
		pytest.skip(message)
	return settings


@pytest.fixture(scope="session", autouse=True)
def test_database(db_settings):
	name = testdb.create_test_database(db_settings)
	try:
		conn = testdb.connect(db_settings, name)
		try:
			seed.seed(conn)
		finally:
			conn.close()

		# Point the app at the test database. These are set explicitly, so values
		# that load_dotenv() may have read from a local .env are replaced.
		app_env = {
			"DB_HOST": db_settings["host"],
			"DB_PORT": str(db_settings["port"]),
			"DB_USER": db_settings["user"],
			"DB_PASSWORD": db_settings["password"],
			"DB_NAME": name,
			"DB_SSLMODE": db_settings["sslmode"],
		}
		saved = {key: os.environ.get(key) for key in app_env}
		os.environ.update(app_env)
		try:
			yield name
		finally:
			for key, value in saved.items():
				if value is None:
					os.environ.pop(key, None)
				else:
					os.environ[key] = value
	finally:
		testdb.drop_test_database(db_settings, name)


@pytest.fixture
def db(db_settings, test_database):
	"""A connection to the test database, for setting up and checking rows."""
	conn = testdb.connect(db_settings, test_database)
	conn.autocommit = True
	try:
		yield conn
	finally:
		conn.close()


@pytest.fixture(autouse=True)
def isolated_test(tmp_path, monkeypatch, db_settings, test_database):
	# The app writes and reads templates/draft<id>.json relative to the working directory.
	(tmp_path / "templates").mkdir()
	monkeypatch.chdir(tmp_path)
	yield
	conn = testdb.connect(db_settings, test_database)
	try:
		with conn, conn.cursor() as cur:
			cur.execute(f"TRUNCATE {', '.join(WRITTEN_TABLES)} RESTART IDENTITY")
	finally:
		conn.close()


@pytest.fixture
def cursor(db):
	"""A cursor for code under test that takes (cur, conn) arguments."""
	with db.cursor() as cur:
		yield cur


@pytest.fixture
def client():
	from app import app

	app.config["TESTING"] = True
	with app.test_client() as client:
		yield client
