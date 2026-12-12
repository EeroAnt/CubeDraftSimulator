"""table_generation_queries.py must create the same tables as schema.sql."""
import pytest

from src.operations.database.queries.table_generation_queries import (
	create_drafts_table_query,
	create_picked_commander_packs_table_query,
	create_picked_packs_table_query,
)

TABLES = ["drafts", "picked_packs", "picked_commander_packs"]


def describe(cur, schema, table):
	cur.execute(
		"""
		SELECT column_name, data_type, character_maximum_length, is_nullable
		FROM information_schema.columns
		WHERE table_schema = %s AND table_name = %s
		ORDER BY ordinal_position""",
		(schema, table),
	)
	columns = cur.fetchall()
	cur.execute(
		"""
		SELECT tc.constraint_type, array_agg(kcu.column_name::text ORDER BY kcu.ordinal_position),
		       max(ccu.table_name::text)
		FROM information_schema.table_constraints tc
		JOIN information_schema.key_column_usage kcu
		  ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema
		LEFT JOIN information_schema.constraint_column_usage ccu
		  ON tc.constraint_type = 'FOREIGN KEY' AND ccu.constraint_name = tc.constraint_name
		WHERE tc.table_schema = %s AND tc.table_name = %s
		  AND tc.constraint_type IN ('PRIMARY KEY', 'FOREIGN KEY')
		GROUP BY tc.constraint_name, tc.constraint_type
		ORDER BY 1, 2""",
		(schema, table),
	)
	return columns, cur.fetchall()


@pytest.fixture
def generated(db_settings, test_database):
	"""Create the tables from table_generation_queries.py in a scratch schema, rolled back afterwards."""
	from Tests.support import testdb

	conn = testdb.connect(db_settings, test_database)
	try:
		with conn.cursor() as cur:
			cur.execute("CREATE SCHEMA tablegen")
			cur.execute("SET LOCAL search_path TO tablegen, public")
			for query in (create_drafts_table_query, create_picked_packs_table_query, create_picked_commander_packs_table_query):
				cur.execute(query())
			yield cur
	finally:
		conn.rollback()
		conn.close()


@pytest.mark.parametrize("table", TABLES)
def test_generated_table_matches_schema_sql(generated, table):
	assert describe(generated, "tablegen", table) == describe(generated, "public", table)
