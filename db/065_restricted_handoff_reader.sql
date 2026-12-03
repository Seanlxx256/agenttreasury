-- Both the application and the restricted download path reconstruct the same frozen document.
-- This inner function runs with its caller's existing table privileges.
CREATE FUNCTION public.supplier_handoff_content_v1(org text,statement bigint,review bigint,subject uuid,advisory bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object('format','agenttreasury.supplier-review.v1','organizationId',$1,'network',m.network,
    'statement',jsonb_build_object('id',s.id::text,'reference',s.reference,'merchantId',s.merchant_id,'version',s.version,
      'periodStart',to_char(s.period_start AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'periodEnd',to_char(s.period_end AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'contentHash',s.content_hash),
    'review',jsonb_build_object('id',v.id::text,'capturedAt',to_char(v.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'evidenceHash',v.evidence_hash),
    'requestId',$4,'terms',v.report->'terms','agreement',t.source_document,'item',i.entry,
    'advisory',CASE WHEN a.id IS NOT NULL THEN jsonb_build_object('id',a.id::text,'planner',a.planner,'algorithm',a.algorithm,'model',a.model,'status',a.status,'result',a.result) END)
  FROM public.supplier_statements s JOIN public.supplier_statement_reviews v ON v.statement_id=s.id
  JOIN public.gateway_merchants m ON m.id=s.merchant_id
  JOIN public.supplier_billing_terms t ON (t.organization_id,t.merchant_id,t.version)=(s.organization_id,s.merchant_id,s.version)
  JOIN LATERAL jsonb_array_elements(v.report->'items') i(entry) ON i.entry->>'requestId'=$4::text
  LEFT JOIN public.operator_advisory_runs a ON a.id=$5 AND a.fee_review_id=v.id AND a.subject=$4 AND a.organization_id=$1
  WHERE s.organization_id=$1 AND s.id=$2 AND v.id=$3
$$;

-- A separately provisioned login receives EXECUTE on this function only. It cannot
-- enumerate operators, use stored token hashes as credentials, or choose the org of a receipt.
CREATE FUNCTION public.read_issued_supplier_handoff(operator_token text,handoff_id bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org text; h public.supplier_review_handoffs%ROWTYPE;
BEGIN
  IF operator_token IS NULL OR operator_token !~ '^wop_[A-Za-z0-9_-]{43}$' THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT o.organization_id INTO org FROM public.work_item_operators o
    WHERE o.token_digest=sha256(convert_to(operator_token,'UTF8')) AND o.revoked_at IS NULL AND 'read'=ANY(o.permissions)
      AND (o.expires_at IS NULL OR o.expires_at>statement_timestamp());
  IF org IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO h FROM public.supplier_review_handoffs WHERE id=handoff_id AND organization_id=org;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not-found'); END IF;
  RETURN jsonb_build_object('status','available',
    'receipt',jsonb_build_object('id',h.id::text,'statementId',h.statement_id::text,'reviewId',h.review_id::text,'requestId',h.request_id,
      'advisoryId',h.advisory_id::text,'operatorId',h.operator_id,'createdAt',to_char(h.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'evidenceSha256',h.evidence_sha256),
    'content',public.supplier_handoff_content_v1(org,h.statement_id,h.review_id,h.request_id,h.advisory_id));
END $$;
REVOKE ALL ON FUNCTION public.read_issued_supplier_handoff(text,bigint) FROM PUBLIC;
