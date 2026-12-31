---
name: supabase-postgres-best-practices
description: "Postgres best practices by Supabase, for Postgres running anywhere. Use when writing or reviewing schemas, column types, primary and foreign keys, constraints, indexes, Row Level Security policies, privileges or queries, and when diagnosing slow queries, connection exhaustion, locking, deadlocks, stale statistics, or rows visible to the wrong user or tenant."
---

# Supabase Postgres Best Practices

Comprehensive performance optimization guide for Postgres, maintained by Supabase. Contains rules across 8 categories, prioritized by impact to guide automated query optimization and schema design.

## When to Apply

Reference these guidelines when:
- Writing SQL queries or designing schemas
- Implementing indexes or query optimization
- Reviewing database performance issues
- Configuring connection pooling or scaling
- Optimizing for Postgres-specific features
- Working with Row-Level Security (RLS)

## Rule Categories by Priority

| Priority | Category | Impact | Prefix |
|----------|----------|--------|--------|
| 1 | Query Performance | CRITICAL | `query-` |
| 2 | Connection Management | CRITICAL | `conn-` |
| 3 | Security & RLS | CRITICAL | `security-` |
| 4 | Schema Design | HIGH | `schema-` |
| 5 | Concurrency & Locking | MEDIUM-HIGH | `lock-` |
| 6 | Data Access Patterns | MEDIUM | `data-` |
| 7 | Monitoring & Diagnostics | LOW-MEDIUM | `monitor-` |
| 8 | Advanced Features | LOW | `advanced-` |

## How to Use

Read the rule file for the problem at hand:

| Area | Files in `references/` |
|---|---|
| Query performance | `query-missing-indexes.md`, `query-composite-indexes.md`, `query-covering-indexes.md`, `query-partial-indexes.md`, `query-index-types.md` |
| Connections | `conn-pooling.md`, `conn-limits.md`, `conn-idle-timeout.md`, `conn-prepared-statements.md` |
| Security and RLS | `security-rls-basics.md`, `security-rls-performance.md`, `security-privileges.md` |
| Schema | `schema-data-types.md`, `schema-primary-keys.md`, `schema-foreign-key-indexes.md`, `schema-constraints.md`, `schema-lowercase-identifiers.md`, `schema-partitioning.md` |
| Locking | `lock-short-transactions.md`, `lock-deadlock-prevention.md`, `lock-skip-locked.md`, `lock-advisory.md` |
| Data access | `data-n-plus-one.md`, `data-pagination.md`, `data-batch-inserts.md`, `data-upsert.md` |
| Diagnostics | `monitor-explain-analyze.md`, `monitor-pg-stat-statements.md`, `monitor-vacuum-analyze.md` |
| Features | `advanced-full-text-search.md`, `advanced-jsonb-indexing.md` |

Each rule shows an incorrect and a correct example. The speed-up figures are rough illustrations: measure on the actual database.

`auth.uid()` and the roles `authenticated` and `anon` in the security examples exist on Supabase; on other Postgres use your own roles and session settings.

## Before touching a real database

The examples are patterns, not commands to run as they are. Anything that changes a live or shared database (DDL, `ALTER SYSTEM`, grants and revokes, dropping or detaching partitions, resetting statistics, data changes) needs the user's explicit yes, after saying what it will lock or remove. `EXPLAIN ANALYZE` really executes the statement: for writes, run it inside a transaction and roll back. On a large busy table build indexes with `CREATE INDEX CONCURRENTLY` (outside a transaction).

## References

- https://www.postgresql.org/docs/current/
- https://supabase.com/docs
- https://wiki.postgresql.org/wiki/Performance_Optimization
- https://supabase.com/docs/guides/database/overview
- https://supabase.com/docs/guides/auth/row-level-security
