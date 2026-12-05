-- Migration: Create user-owned skills table
-- Run: psql -h localhost -U postgres -d postgres -f migrations/002_create_skills.sql
-- Length limits must stay in sync with src/domains/skills/constants.py.

CREATE TABLE IF NOT EXISTS skills (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name        VARCHAR(64)  NOT NULL,
    description VARCHAR(300) NOT NULL,
    content     TEXT         NOT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_skills_user_id_name UNIQUE (user_id, name)
);
