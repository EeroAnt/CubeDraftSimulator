# Kept in line with schema.sql (the committed dump of the real schema).
# Tests/table_generation_test.py checks that they match.

def create_drafts_table_query():
    sql = """
    CREATE TABLE drafts (
        draft_id VARCHAR(4) NOT NULL,
        card_id INT NOT NULL REFERENCES cards(id),
        seat VARCHAR(4) NOT NULL,
        username VARCHAR(16) NOT NULL,
        PRIMARY KEY (draft_id, card_id, seat)
    );
    """
    return sql

def create_picked_packs_table_query():
    sql = """
    CREATE TABLE picked_packs (
        id SERIAL PRIMARY KEY,
        pick1 INT,
        pick2 INT,
        pick3 INT,
        pick4 INT,
        pick5 INT,
        pick6 INT,
        pick7 INT,
        pick8 INT,
        pick9 INT,
        pick10 INT,
        pick11 INT,
        pick12 INT,
        pick13 INT,
        pick14 INT,
        pick15 INT
    );
    """
    return sql

def create_picked_commander_packs_table_query():
    sql = """
    CREATE TABLE picked_commander_packs (
        id SERIAL PRIMARY KEY,
        pick1 INT,
        pick2 INT,
        pick3 INT,
        pick4 INT,
        pick5 INT
    );
    """
    return sql
