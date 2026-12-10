-- Migration to add get_dynamic_chart_data RPC function for reporting

-- Drop the function if it already exists
DROP FUNCTION IF EXISTS public.get_dynamic_chart_data;

CREATE OR REPLACE FUNCTION public.get_dynamic_chart_data(
  x_col text,
  y_col text,
  op text,           -- 'COUNT', 'SUM', 'AVG'
  sub_col text DEFAULT NULL,
  date_col text DEFAULT NULL,
  start_date timestamptz DEFAULT NULL,
  end_date timestamptz DEFAULT NULL,
  owner_id_filter uuid DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY INVOKER -- Important: Runs with the privileges of the calling user, enforcing RLS natively!
AS $$
DECLARE
  sql_query text;
  x_expr text;
  y_expr text;
  sub_expr text;
  date_expr text;
  agg_expr text;
  where_clause text := 'WHERE 1=1';
  result_json json;
BEGIN
  -- 1. Safelisting and Expression Building
  
  -- Function to build safe expressions (base column or custom_data JSONB extraction)
  -- Uses format(%I) for base columns to prevent SQL injection, and %L for JSON keys.
  -- X-Axis
    IF x_col LIKE 'custom.%' THEN
      x_expr := format('custom_data->>%L', substring(x_col from 8));
    ELSE
      x_expr := format('%I', x_col);
    END IF;

    -- Sub-Group Axis
    IF sub_col IS NOT NULL AND sub_col <> '' THEN
      IF sub_col LIKE 'custom.%' THEN
        sub_expr := format('custom_data->>%L', substring(sub_col from 8));
      ELSE
        sub_expr := format('%I', sub_col);
      END IF;
    ELSE
      sub_expr := 'NULL';
    END IF;

    -- Y-Axis
    IF y_col LIKE 'custom.%' THEN
      -- Try to cast the text value to numeric for aggregation
      y_expr := format('NULLIF(custom_data->>%L, '''')::numeric', substring(y_col from 8));
    ELSE
      y_expr := format('%I', y_col);
    END IF;

    -- Date Column
    IF date_col IS NOT NULL AND date_col <> '' THEN
      IF date_col LIKE 'custom.%' THEN
        date_expr := format('NULLIF(custom_data->>%L, '''')::timestamptz', substring(date_col from 8));
      ELSE
        date_expr := format('%I', date_col);
      END IF;
    END IF;

  -- 2. Aggregation Operator
  IF op = 'COUNT' THEN
    agg_expr := 'COUNT(*)';
  ELSIF op = 'SUM' THEN
    agg_expr := format('SUM(%s)', y_expr);
  ELSIF op = 'AVG' THEN
    agg_expr := format('AVG(%s)', y_expr);
  ELSE
    RAISE EXCEPTION 'Invalid operation %', op;
  END IF;

  -- 3. Filters
  IF owner_id_filter IS NOT NULL THEN
    where_clause := where_clause || format(' AND owner_id = %L', owner_id_filter);
  END IF;

  IF date_col IS NOT NULL AND date_col <> '' AND start_date IS NOT NULL AND end_date IS NOT NULL THEN
    where_clause := where_clause || format(' AND %s >= %L AND %s <= %L', date_expr, start_date, date_expr, end_date);
  END IF;

  -- 4. Build Final Query
  IF sub_col IS NOT NULL AND sub_col <> '' THEN
    sql_query := format('
      SELECT json_agg(t) FROM (
        SELECT 
          COALESCE((%s)::text, ''غير محدد'') as x, 
          COALESCE((%s)::text, ''غير محدد'') as sub, 
          %s as y 
        FROM public.leads 
        %s 
        GROUP BY 1, 2
      ) t
    ', x_expr, sub_expr, agg_expr, where_clause);
  ELSE
    sql_query := format('
      SELECT json_agg(t) FROM (
        SELECT 
          COALESCE((%s)::text, ''غير محدد'') as x, 
          %s as y 
        FROM public.leads 
        %s 
        GROUP BY 1
        ORDER BY 2 DESC
      ) t
    ', x_expr, agg_expr, where_clause);
  END IF;

  -- 5. Execute dynamic query
  EXECUTE sql_query INTO result_json;

  -- Return empty array instead of null if no results
  RETURN COALESCE(result_json, '[]'::json);
END;
$$;
