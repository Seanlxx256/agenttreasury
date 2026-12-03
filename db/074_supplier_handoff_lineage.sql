-- Previously issued receipts retain the original bytes. Only a review captured
-- with an immutable statement history contributes additional packet fields.
ALTER FUNCTION public.supplier_handoff_content_v1(text,bigint,bigint,uuid,bigint) RENAME TO supplier_handoff_content_base_v1;
CREATE FUNCTION public.supplier_handoff_content_v1(org text,statement bigint,review bigint,subject uuid,advisory bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN v.report ? 'statementHistory' THEN jsonb_set(b.body,'{statement,history}',v.report->'statementHistory')
    ELSE b.body END FROM public.supplier_statement_reviews v
    CROSS JOIN LATERAL (SELECT public.supplier_handoff_content_base_v1($1,$2,$3,$4,$5) AS body) b
    WHERE v.id=$3 AND v.statement_id=$2
$$;
