---
title: Optimize RLS Policies for Performance
impact: HIGH
impactDescription: 5-10x faster RLS queries with proper patterns
tags: rls, performance, security, optimization
---

## Optimize RLS Policies for Performance

Poorly written RLS policies can cause severe performance issues. Use subqueries and indexes strategically.

**Incorrect (function called for every row):**

```sql
create policy orders_policy on orders
  using (auth.uid() = user_id);  -- auth.uid() called per row!

-- With 1M rows, auth.uid() is called 1M times
```

**Correct (wrap functions in SELECT):**

```sql
create policy orders_policy on orders
  using ((select auth.uid()) = user_id);  -- Called once, cached

-- 100x+ faster on large tables
```

Use security definer functions for complex checks:

`SECURITY DEFINER` functions run with the creator's privileges and bypass RLS on any tables they touch — which is what makes them useful for internal lookups, but also what makes them dangerous if misused. Always include an explicit `auth.uid()` check inside the function body, keep them in a non-exposed schema, and revoke `EXECUTE` from `PUBLIC` and from any role that shouldn't call them. A role whose queries run a policy that calls the function still needs `EXECUTE` on it, and `USAGE` on its schema.

```sql
-- Create helper function in a private schema
create or replace function private.my_team_ids()
returns setof bigint
language sql
security definer
set search_path = ''
as $$
  -- always filter on the calling user's identity inside the function
  select team_id from public.team_members
  where user_id = (select auth.uid());
$$;

-- Only the roles whose policies need it may execute it
revoke execute on function private.my_team_ids() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.my_team_ids() to authenticated;

-- The subquery does not depend on the row, so it is evaluated once per query
create policy team_orders_policy on orders
  to authenticated
  using (team_id in (select private.my_team_ids()));
```

Always add indexes on columns used in RLS policies:

```sql
create index orders_user_id_idx on orders (user_id);
create index orders_team_id_idx on orders (team_id);
```

Reference: [RLS Performance](https://supabase.com/docs/guides/database/postgres/row-level-security#rls-performance-recommendations)
