ALTER TABLE work_item_operators DROP CONSTRAINT work_item_operators_permissions_check;
ALTER TABLE work_item_operators ADD CONSTRAINT work_item_operators_permissions_check CHECK (
  array_ndims(permissions)=1 AND array_position(permissions,NULL) IS NULL AND permissions @> ARRAY['read']
  AND permissions <@ ARRAY['read','open','collect-evidence','follow-up','assign','escalate','accept','approve-refund']
  AND (NOT ('approve-refund'=ANY(permissions)) OR (role='finance' AND identity_kind='person'))
);
