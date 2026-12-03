ALTER TABLE supplier_party_replies DROP CONSTRAINT supplier_party_replies_kind_check,
  ADD CHECK(kind IN ('retry-timeline','credit-memo','plan-configuration','provider-price','dedup-retention'));
