-- =================================================================================
-- 0025_update_dynamic_chart_rpc.sql
-- Update get_dynamic_chart_data to support filtering by an array of owner IDs
-- =================================================================================

DROP FUNCTION IF EXISTS public.get_dynamic_chart_data;

CREATE OR REPLACE FUNCTION public.get_dynamic_chart_data(
  x_col text,
  y_col text,
  op text,           -- 'COUNT', 'SUM', 'AVG'
  sub_col text DEFAULT NULL,
  date_col text DEFAULT NULL,
  start_date timestamptz DEFAULT NULL,
  end_date timestamptz DEFAULT NULL,
  owner_ids_filter uuid[] DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY INVOKER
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
  IF owner_ids_filter IS NOT NULL AND array_length(owner_ids_filter, 1) > 0 THEN
    where_clause := where_clause || format(' AND owner_id = ANY(%L::uuid[])', owner_ids_filter);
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
      ) t
    ', x_expr, agg_expr, where_clause);
  END IF;

  -- 5. Execute and Return
  EXECUTE sql_query INTO result_json;
  
  RETURN COALESCE(result_json, '[]'::json);
END;
$$;
