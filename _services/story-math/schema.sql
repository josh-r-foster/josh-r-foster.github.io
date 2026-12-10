CREATE SCHEMA IF NOT EXISTS story_math;

CREATE TABLE IF NOT EXISTS story_math.saves (
    id text PRIMARY KEY CHECK (id ~ '^[0-9a-f]{64}$'),
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    encrypted_save text NOT NULL CHECK (octet_length(encrypted_save) BETWEEN 32 AND 1500000),
    updated_at timestamptz NOT NULL DEFAULT now()
);
