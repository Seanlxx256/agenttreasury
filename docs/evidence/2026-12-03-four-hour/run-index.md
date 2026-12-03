# Four-hour run index

Window: 2026-12-03 02:07:38–06:07:38 Asia/Shanghai. The table uses UTC. Commands, inspections, error details and explanations are in [the append-only activity journal](activity.jsonl) and linked files. An exit code describes that invocation. Several negative-control and environment-discovery commands are expected to fail; see the engineering report for interpretation.

| Start UTC | End UTC | Elapsed s | Exit | Run and output |
| --- | --- | ---: | ---: | --- |
| 18:08:56 | 18:09:49 | 53 | 0 | [00-baseline-tests](00-baseline-tests.log) |
| 18:11:21 | 18:11:28 | 7 | 0 | [01-operator-audit-build](01-operator-audit-build.log) |
| 18:11:33 | 18:11:39 | 6 | 0 | [02-operator-audit-integration](02-operator-audit-integration.log) |
| 18:15:58 | 18:16:05 | 7 | 2 | [03-evidence-workflow-build](03-evidence-workflow-build.log) |
| 18:16:33 | 18:16:40 | 7 | 2 | [04-evidence-workflow-build](04-evidence-workflow-build.log) |
| 18:16:54 | 18:17:01 | 7 | 0 | [05-evidence-workflow-build](05-evidence-workflow-build.log) |
| 18:17:05 | 18:17:57 | 52 | 1 | [06-evidence-workflow-suite](06-evidence-workflow-suite.log) |
| 18:18:27 | 18:18:34 | 7 | 0 | [07-paired-candidate-build](07-paired-candidate-build.log) |
| 18:21:44 | 18:21:50 | 6 | 0 | [08-refund-correction-build](08-refund-correction-build.log) |
| 18:21:58 | 18:22:50 | 52 | 0 | [09-refund-correction-local-suite](09-refund-correction-local-suite.log) |
| 18:22:24 | 18:22:24 | 0 | 7 | [10-model-loopback-probe](10-model-loopback-probe.log) |
| 18:22:30 | 18:22:37 | 7 | 7 | [11-model-loopback-approved-probe](11-model-loopback-approved-probe.log) |
| 18:23:03 | 18:23:35 | 32 | 0 | [12-simulated-witness-v2](12-simulated-witness-v2.log) |
| 18:25:29 | 18:26:04 | 35 | 0 | [13-development-witness-v2](13-development-witness-v2.log) |
| 18:32:17 | 18:32:24 | 7 | 0 | [14-supplier-core-build](14-supplier-core-build.log) |
| 18:33:53 | 18:34:00 | 7 | 0 | [15-supplier-tests-build](15-supplier-tests-build.log) |
| 18:34:04 | 18:34:09 | 5 | 0 | [16-supplier-workflow](16-supplier-workflow.log) |
| 18:36:23 | 18:36:29 | 6 | 0 | [17-shadow-console-build](17-shadow-console-build.log) |
| 18:37:31 | 18:37:37 | 6 | 1 | [18-soak-preflight](18-soak-preflight.log) |
| 18:38:03 | 18:38:11 | 8 | 0 | [19-soak-preflight-corrected](19-soak-preflight-corrected.log) |
| 18:38:21 | 21:38:27 | 10806 | 0 | [20-endurance-3h](20-endurance-3h.log) |
| 18:38:49 | 18:38:56 | 7 | 0 | [21-shadow-tests-build](21-shadow-tests-build.log) |
| 18:39:04 | 18:39:10 | 6 | 0 | [22-shadow-and-admission](22-shadow-and-admission.log) |
| 18:40:52 | 18:40:59 | 7 | 0 | [23-fee-evaluation-build](23-fee-evaluation-build.log) |
| 18:41:04 | 18:43:29 | 145 | 0 | [24-fee-paired-qwen3b](24-fee-paired-qwen3b.log) |
| 18:47:41 | 18:47:48 | 7 | 0 | [25-procurement-spend-build](25-procurement-spend-build.log) |
| 18:48:01 | 18:48:02 | 1 | 1 | [26-public-directory-sandbox](26-public-directory-sandbox.log) |
| 18:48:09 | 18:48:15 | 6 | 0 | [27-public-directory-read](27-public-directory-read.log) |
| 18:49:33 | 18:49:39 | 6 | 0 | [28-procurement-tests-build](28-procurement-tests-build.log) |
| 18:49:46 | 18:49:51 | 5 | 0 | [29-procurement-spend-integration](29-procurement-spend-integration.log) |
| 18:51:04 | 18:51:04 | 0 | 0 | [30-native-fee-source-hashes](30-native-fee-source-hashes.log) |
| 18:54:45 | 18:54:51 | 6 | 2 | [31-clause-eval-build](31-clause-eval-build.log) |
| 18:55:00 | 18:55:06 | 6 | 0 | [32-clause-eval-build-corrected](32-clause-eval-build-corrected.log) |
| 18:55:12 | 18:55:36 | 24 | 0 | [33-conditional-fee-qwen3b](33-conditional-fee-qwen3b.log) |
| 18:57:29 | 18:57:36 | 7 | 0 | [34-pilot-build](34-pilot-build.log) |
| 18:57:50 | 18:57:53 | 3 | 0 | [35-local-model-manifest](35-local-model-manifest.log) |
| 18:58:04 | 18:58:44 | 40 | 0 | [36-conditional-fee-qwen7b](36-conditional-fee-qwen7b.log) |
| 18:58:14 | 18:58:18 | 4 | 0 | [37-pilot-prepare](37-pilot-prepare.log) |
| 18:58:19 | 18:58:21 | 2 | 0 | [38-pilot-unenrolled](38-pilot-unenrolled.log) |
| 18:59:32 | 18:59:40 | 8 | 0 | [39-pilot-tests-build](39-pilot-tests-build.log) |
| 18:59:55 | 18:59:56 | 1 | 0 | [40-pilot-tests](40-pilot-tests.log) |
| 19:01:32 | 19:02:30 | 58 | 1 | [41-midpoint-regression](41-midpoint-regression.log) |
| 19:03:41 | 19:03:48 | 7 | 0 | [42-recovery-diagnosis](42-recovery-diagnosis.log) |
| 19:04:59 | 19:05:06 | 7 | 0 | [43-training-build](43-training-build.log) |
| 19:05:13 | 19:05:13 | 0 | 0 | [44-training-readiness](44-training-readiness.log) |
| 19:05:13 | 19:05:14 | 1 | 0 | [45-blank-review-handoff](45-blank-review-handoff.log) |
| 19:07:06 | 19:07:12 | 6 | 0 | [46-enterprise-workflow-build](46-enterprise-workflow-build.log) |
| 19:08:16 | 19:08:22 | 6 | 0 | [47-handoff-training-build](47-handoff-training-build.log) |
| 19:08:29 | 19:08:34 | 5 | 1 | [48-handoff-training-contract](48-handoff-training-contract.log) |
| 19:10:31 | 19:10:32 | 1 | 0 | [49-challenge-precommitment](49-challenge-precommitment.log) |
| 19:12:35 | 19:12:42 | 7 | 0 | [50-fee-challenge-build](50-fee-challenge-build.log) |
| 19:12:42 | 19:12:43 | 1 | 0 | [51-training-regression](51-training-regression.log) |
| 19:12:49 | 19:13:05 | 16 | 0 | [52-few-shot-development-3b](52-few-shot-development-3b.log) |
| 19:13:05 | 19:13:17 | 12 | 0 | [53-few-shot-challenge-3b](53-few-shot-challenge-3b.log) |
| 19:13:17 | 19:13:47 | 30 | 0 | [54-few-shot-challenge-7b](54-few-shot-challenge-7b.log) |
| 19:19:40 | 19:19:46 | 6 | 0 | [55-acceptance-witness-build](55-acceptance-witness-build.log) |
| 19:19:55 | 19:20:21 | 26 | 0 | [56-enterprise-browser-acceptance](56-enterprise-browser-acceptance.log) |
| 19:20:55 | 19:21:01 | 6 | 0 | [57-normalized-witness-build](57-normalized-witness-build.log) |
| 19:21:07 | 19:21:12 | 5 | 0 | [58-identity-witness-and-finance](58-identity-witness-and-finance.log) |
| 19:22:56 | 19:23:03 | 7 | 0 | [59-durable-lease-build](59-durable-lease-build.log) |
| 19:23:09 | 19:26:29 | 200 | 0 | [60-real-advisory-crash](60-real-advisory-crash.log) |
| 19:29:17 | 19:29:24 | 7 | 0 | [61-distribution-build](61-distribution-build.log) |
| 19:29:28 | 19:29:37 | 9 | 0 | [62-distribution-verification](62-distribution-verification.log) |
| 19:31:24 | 19:31:30 | 6 | 0 | [63-explicit-fallback-build](63-explicit-fallback-build.log) |
| 19:31:36 | 19:31:42 | 6 | 0 | [64-fallback-billing-chronology](64-fallback-billing-chronology.log) |
| 19:34:31 | 19:34:38 | 7 | 0 | [65-spend-feed-build](65-spend-feed-build.log) |
| 19:35:59 | 19:39:31 | 212 | 0 | [66-enterprise-acceptance-and-load](66-enterprise-acceptance-and-load.log) |
| 19:37:04 | 19:37:10 | 6 | 0 | [67-training-package-metadata](67-training-package-metadata.log) |
| 19:37:04 | 19:37:12 | 8 | 0 | [67-training-weights-metadata](67-training-weights-metadata.log) |
| 19:37:41 | 19:37:42 | 1 | 0 | [68-training-venv](68-training-venv.log) |
| 19:37:49 | 19:38:51 | 62 | 0 | [69-isolated-training-install](69-isolated-training-install.log) |
| 19:38:27 | 19:39:24 | 57 | 0 | [70-fetch-pinned-public-weights](70-fetch-pinned-public-weights.log) |
| 19:40:26 | 19:40:27 | 1 | 0 | [71-prepare-adapter-splits](71-prepare-adapter-splits.log) |
| 19:40:27 | 19:40:27 | 0 | 0 | [72-pinned-ml-stack](72-pinned-ml-stack.log) |
| 19:40:28 | 19:40:28 | 0 | 0 | [72-model-content-manifest](72-model-content-manifest.log) |
| 19:40:44 | 19:42:27 | 103 | 0 | [73-synthetic-qlora-training](73-synthetic-qlora-training.log) |
| 19:41:54 | 19:41:58 | 4 | 0 | [74-release-owned-qa-model](74-release-owned-qa-model.log) |
| 19:43:23 | 19:43:25 | 2 | 1 | [75-public-rpc-sandbox](75-public-rpc-sandbox.log) |
| 19:43:31 | 19:43:40 | 9 | 1 | [76-public-finalized-arc-verification](76-public-finalized-arc-verification.log) |
| 19:44:07 | 19:44:25 | 18 | 0 | [77-held-out-adapter-vs-base](77-held-out-adapter-vs-base.log) |
| 19:46:00 | 19:46:06 | 6 | 0 | [78-common-adapter-grader-build](78-common-adapter-grader-build.log) |
| 19:46:18 | 19:46:19 | 1 | 0 | [79-paired-regression-through-real-agent](79-paired-regression-through-real-agent.log) |
| 19:46:42 | 19:46:49 | 7 | 0 | [80-arc-canonical-block-fallback](80-arc-canonical-block-fallback.log) |
| 19:50:02 | 19:50:08 | 6 | 0 | [81-triage-build](81-triage-build.log) |
| 19:51:35 | 19:51:42 | 7 | 0 | [82-routing-tests-build](82-routing-tests-build.log) |
| 19:51:46 | 19:51:53 | 7 | 0 | [83-named-routing-scope](83-named-routing-scope.log) |
| 19:53:12 | 19:53:18 | 6 | 0 | [84-arc-buyer-replay](84-arc-buyer-replay.log) |
| 19:54:03 | 19:54:03 | 0 | 1 | [85-redis-download-preflight](85-redis-download-preflight.log) |
| 19:54:08 | 19:54:08 | 0 | 6 | [85b-redis-download-sandbox](85b-redis-download-sandbox.log) |
| 19:54:16 | 19:54:24 | 8 | 0 | [86-redis-source](86-redis-source.log) |
| 19:56:07 | 19:56:14 | 7 | 0 | [87-atomic-admission-build](87-atomic-admission-build.log) |
| 19:56:48 | 19:56:54 | 6 | 0 | [88-model-pressure-build](88-model-pressure-build.log) |
| 19:57:12 | 19:57:12 | 0 | 0 | [89-redis-verified-extract](89-redis-verified-extract.log) |
| 19:57:19 | 19:57:37 | 18 | 0 | [90-temporary-redis-build](90-temporary-redis-build.log) |
| 19:57:19 | 19:57:26 | 7 | 0 | [90-admission-regressions](90-admission-regressions.log) |
| 19:59:16 | 19:59:28 | 12 | 0 | [91-live-redis-fault-recovery](91-live-redis-fault-recovery.log) |
| 20:00:37 | 20:00:43 | 6 | 0 | [92-service-identity-build](92-service-identity-build.log) |
| 20:00:53 | 20:01:01 | 8 | 1 | [93-identity-regressions](93-identity-regressions.log) |
| 20:01:49 | 20:01:54 | 5 | 1 | [94-second-profile-preflight](94-second-profile-preflight.log) |
| 20:02:11 | 20:02:18 | 7 | 0 | [95-service-expiry-fix-build](95-service-expiry-fix-build.log) |
| 20:02:25 | 20:02:32 | 7 | 0 | [96-identity-expiry-repeat](96-identity-expiry-repeat.log) |
| 20:02:25 | 20:02:34 | 9 | 0 | [96-enterprise-profile-repeat](96-enterprise-profile-repeat.log) |
| 20:02:46 | 21:33:32 | 5446 | 0 | [97-90min-scope-service-endurance](97-90min-scope-service-endurance.log) |
| 20:05:59 | 20:06:05 | 6 | 0 | [98-conditional-replies-build](98-conditional-replies-build.log) |
| 20:07:39 | 20:07:45 | 6 | 0 | [99-reply-workflow-build](99-reply-workflow-build.log) |
| 20:07:50 | 20:08:52 | 62 | 1 | [100-midpoint-entire-suite](100-midpoint-entire-suite.log) |
| 20:08:58 | 20:08:59 | 1 | 6 | [101-replication-tools-preflight](101-replication-tools-preflight.log) |
| 20:09:04 | 20:09:12 | 8 | 0 | [102-postgres-official-source](102-postgres-official-source.log) |
| 20:10:05 | 20:10:12 | 7 | 0 | [103-console-regression-build](103-console-regression-build.log) |
| 20:10:15 | 20:10:15 | 0 | 0 | [104-real-console-script-regression](104-real-console-script-regression.log) |
| 20:10:25 | 20:10:28 | 3 | 0 | [105-database-source-verification](105-database-source-verification.log) |
| 20:10:33 | 20:11:06 | 33 | 2 | [106-build-pg-client-tools](106-build-pg-client-tools.log) |
| 20:12:07 | 20:12:09 | 2 | 0 | [107-serial-postgres-client-build](107-serial-postgres-client-build.log) |
| 20:13:02 | 20:13:09 | 7 | 0 | [108-original-agreement-build](108-original-agreement-build.log) |
| 20:13:55 | 20:14:01 | 6 | 0 | [109-agreement-and-reply-tests-build](109-agreement-and-reply-tests-build.log) |
| 20:14:08 | 20:14:13 | 5 | 0 | [110-verified-origins-and-replies](110-verified-origins-and-replies.log) |
| 20:18:16 | 20:18:16 | 0 | 0 | [111-private-postgres-client-install](111-private-postgres-client-install.log) |
| 20:19:37 | 20:19:48 | 11 | 1 | [112-hot-backup-recovery](112-hot-backup-recovery.log) |
| 20:20:09 | 20:20:16 | 7 | 0 | [113-canonical-hot-restore](113-canonical-hot-restore.log) |
| 20:20:58 | 20:21:52 | 54 | 1 | [114-browser-verified-originals](114-browser-verified-originals.log) |
| 20:22:01 | 20:22:01 | 0 | 0 | [115-stability-precommitment](115-stability-precommitment.log) |
| 20:22:17 | 20:22:37 | 20 | 0 | [116-visible-inquiry-browser](116-visible-inquiry-browser.log) |
| 20:22:37 | 20:23:39 | 62 | 0 | [117-paired-clause-stability](117-paired-clause-stability.log) |
| 20:24:39 | 20:24:46 | 7 | 0 | [118-legacy-finance-build](118-legacy-finance-build.log) |
| 20:24:46 | 20:24:53 | 7 | 0 | [119-real-concurrent-upgrade](119-real-concurrent-upgrade.log) |
| 20:28:11 | 20:28:19 | 8 | 0 | [120-network-scoping-build](120-network-scoping-build.log) |
| 20:28:19 | 20:28:25 | 6 | 0 | [121-separate-network-ledgers](121-separate-network-ledgers.log) |
| 20:32:43 | 20:32:49 | 6 | 0 | [122-portable-evidence-build](122-portable-evidence-build.log) |
| 20:32:49 | 20:32:55 | 6 | 0 | [123-portable-evidence-tests](123-portable-evidence-tests.log) |
| 20:33:03 | 20:33:35 | 32 | 0 | [124-full-enterprise-browser](124-full-enterprise-browser.log) |
| 20:35:18 | 20:35:18 | 0 | 0 | [125-release-profile-syntax](125-release-profile-syntax.log) |
| 20:35:24 | 20:35:39 | 15 | 0 | [126-release-soak-preflight](126-release-soak-preflight.log) |
| 20:35:30 | 20:36:45 | 75 | 0 | [127-full-database-regression](127-full-database-regression.log) |
| 20:35:49 | 21:55:55 | 4806 | 0 | [128-handoff-80m-endurance](128-handoff-80m-endurance.log) |
| 20:38:46 | 20:38:52 | 6 | 0 | [129-restricted-reader-build](129-restricted-reader-build.log) |
| 20:38:52 | 20:38:58 | 6 | 1 | [130-real-restricted-reader](130-real-restricted-reader.log) |
| 20:40:10 | 20:40:15 | 5 | 0 | [131-parameter-bound-reader](131-parameter-bound-reader.log) |
| 20:40:48 | 20:40:50 | 2 | 0 | [132-recovery-client-build](132-recovery-client-build.log) |
| 20:40:50 | 20:40:50 | 0 | 0 | [132-verify-backup-build](132-verify-backup-build.log) |
| 20:40:50 | 20:40:52 | 2 | 0 | [132-archived-wal-reader-build](132-archived-wal-reader-build.log) |
| 20:41:34 | 20:41:34 | 0 | 0 | [133-install-pg_basebackup](133-install-pg_basebackup.log) |
| 20:41:34 | 20:41:35 | 1 | 0 | [133-install-pg_verifybackup](133-install-pg_verifybackup.log) |
| 20:41:35 | 20:41:35 | 0 | 0 | [133-install-pg_waldump](133-install-pg_waldump.log) |
| 20:42:46 | 20:42:54 | 8 | 0 | [134-point-in-time-recovery](134-point-in-time-recovery.log) |
| 20:43:22 | 20:43:29 | 7 | 0 | [135-acl-preserving-backup](135-acl-preserving-backup.log) |
| 20:46:57 | 20:46:57 | 0 | 0 | [136-public-docs-protocol](136-public-docs-protocol.log) |
| 20:46:57 | 20:47:22 | 25 | 0 | [137-public-fee-evidence](137-public-fee-evidence.log) |
| 20:49:07 | 20:49:14 | 7 | 0 | [138-quantity-accounting-build](138-quantity-accounting-build.log) |
| 20:50:14 | 20:50:21 | 7 | 0 | [139-metered-fixture-build](139-metered-fixture-build.log) |
| 20:50:21 | 20:50:28 | 7 | 0 | [140-real-meter-reconciliation](140-real-meter-reconciliation.log) |
| 20:52:34 | 20:52:34 | 0 | 0 | [141-report-layout-draft](141-report-layout-draft.log) |
| 20:55:14 | 20:55:16 | 2 | 0 | [142-report-render](142-report-render.log) |
| 20:57:19 | 20:57:25 | 6 | 0 | [143-quantity-capacity-build](143-quantity-capacity-build.log) |
| 20:57:31 | 20:58:05 | 34 | 1 | [144-quantity-web-7b](144-quantity-web-7b.log) |
| 20:57:55 | 20:58:04 | 9 | 0 | [145-capacity-test-build](145-capacity-test-build.log) |
| 20:58:09 | 20:58:18 | 9 | 1 | [146-quantity-cap-boundary](146-quantity-cap-boundary.log) |
| 20:58:43 | 20:58:50 | 7 | 0 | [147-register-meter-capacity](147-register-meter-capacity.log) |
| 20:58:57 | 20:59:07 | 10 | 0 | [148-quantity-cap-boundary](148-quantity-cap-boundary.log) |
| 20:58:57 | 20:59:18 | 21 | 0 | [149-final-metered-browser](149-final-metered-browser.log) |
| 21:00:09 | 21:00:09 | 0 | 0 | [150-source-routing-preregistration](150-source-routing-preregistration.log) |
| 21:01:07 | 21:01:14 | 7 | 0 | [151-expanded-source-build](151-expanded-source-build.log) |
| 21:01:55 | 21:03:30 | 95 | 0 | [152-real-7b-source-routing](152-real-7b-source-routing.log) |
| 21:02:40 | 21:02:40 | 0 | 0 | [153-draft-visual-index](153-draft-visual-index.log) |
| 21:03:11 | 21:03:16 | 5 | 0 | [154-font-path-render](154-font-path-render.log) |
| 21:03:40 | 21:03:50 | 10 | 0 | [156-final-wal-restore](156-final-wal-restore.log) |
| 21:03:40 | 21:03:48 | 8 | 0 | [155-metered-online-backup](155-metered-online-backup.log) |
| 21:07:42 | 21:07:49 | 7 | 0 | [157-recovery-and-source-tests-build](157-recovery-and-source-tests-build.log) |
| 21:07:56 | 21:08:02 | 6 | 0 | [158-guard-and-routing-integration](158-guard-and-routing-integration.log) |
| 21:07:56 | 21:08:07 | 11 | 0 | [159-wal-cutover](159-wal-cutover.log) |
| 21:09:20 | 21:10:04 | 44 | 0 | [160-neutral-source-routing](160-neutral-source-routing.log) |
| 21:11:10 | 21:11:11 | 1 | 0 | [161-supplier-pilot-preparation](161-supplier-pilot-preparation.log) |
| 21:11:48 | 21:11:59 | 11 | 0 | [162-blinded-supplier-browser](162-blinded-supplier-browser.log) |
| 21:14:08 | 21:14:15 | 7 | 0 | [163-release-guard-build](163-release-guard-build.log) |
| 21:14:24 | 21:14:31 | 7 | 0 | [165-final-online-restore](165-final-online-restore.log) |
| 21:14:24 | 21:14:34 | 10 | 0 | [164-production-entry-cutover](164-production-entry-cutover.log) |
| 21:14:43 | 21:14:45 | 2 | 0 | [166-training-mask-audit](166-training-mask-audit.log) |
| 21:15:41 | 21:15:41 | 0 | 0 | [167-freeze-document-transfer](167-freeze-document-transfer.log) |
| 21:16:29 | 21:16:30 | 1 | 0 | [168-factorized-training-data](168-factorized-training-data.log) |
| 21:16:48 | 21:17:34 | 46 | 0 | [169-factorized-qlora](169-factorized-qlora.log) |
| 21:18:56 | 21:19:03 | 7 | 0 | [170-archive-pilot-build](170-archive-pilot-build.log) |
| 21:19:03 | 21:19:04 | 1 | 0 | [171-archive-pilot-gates](171-archive-pilot-gates.log) |
| 21:19:10 | 21:20:29 | 79 | 0 | [172-final-portfolio](172-final-portfolio.log) |
| 21:20:18 | 21:20:27 | 9 | 0 | [173-factorized-25-case-transfer](173-factorized-25-case-transfer.log) |
| 21:22:02 | 21:22:03 | 1 | 0 | [174-readable-font-layout](174-readable-font-layout.log) |
| 21:23:32 | 21:23:38 | 6 | 1 | [175-metered-preflight](175-metered-preflight.log) |
| 21:24:02 | 21:24:13 | 11 | 0 | [176-metered-preflight](176-metered-preflight.log) |
| 21:24:18 | 22:01:24 | 2226 | 0 | [177-release-metered-37m](177-release-metered-37m.log) |
| 21:24:54 | 21:24:55 | 1 | 6 | [178-node22-release-preflight](178-node22-release-preflight.log) |
| 21:25:00 | 21:25:05 | 5 | 0 | [179-node22-release-checksums](179-node22-release-checksums.log) |
| 21:25:27 | 21:25:36 | 9 | 0 | [180-pinned-node22-download](180-pinned-node22-download.log) |
| 21:25:59 | 21:26:03 | 4 | 0 | [181-clean-release-staging](181-clean-release-staging.log) |
| 21:26:10 | 21:26:12 | 2 | 1 | [182-clean-npm-ci-offline](182-clean-npm-ci-offline.log) |
| 21:26:36 | 21:26:54 | 18 | 0 | [183-clean-locked-npm-install](183-clean-locked-npm-install.log) |
| 21:28:06 | 21:29:31 | 85 | 0 | [184-pristine-node22-portfolio](184-pristine-node22-portfolio.log) |
| 21:29:24 | 21:29:24 | 0 | 0 | [185-expanded-report-draft](185-expanded-report-draft.log) |
| 21:29:30 | 21:29:34 | 4 | 0 | [186-expanded-report-render](186-expanded-report-render.log) |
| 21:33:47 | 21:33:58 | 11 | 1 | [187-packaged-node22](187-packaged-node22.log) |
| 21:33:51 | 21:35:17 | 86 | 0 | [188-closing-node25-release](188-closing-node25-release.log) |
| 21:34:41 | 21:34:52 | 11 | 0 | [189-production-runtime-repeat](189-production-runtime-repeat.log) |
| 21:37:20 | 21:37:21 | 1 | 0 | [190-blind-supplier-review-forms](190-blind-supplier-review-forms.log) |
| 21:37:21 | 21:37:21 | 0 | 0 | [191-pin-base-model](191-pin-base-model.log) |
| 21:38:02 | 21:38:13 | 11 | 0 | [192-separate-reviewer-browser](192-separate-reviewer-browser.log) |
| 21:38:24 | 21:38:27 | 3 | 0 | [193-fresh-final-source](193-fresh-final-source.log) |
| 21:38:36 | 21:38:41 | 5 | 0 | [194-final-node22-cached-ci](194-final-node22-cached-ci.log) |
| 21:38:40 | 21:40:14 | 94 | 0 | [195-final-node25-ci](195-final-node25-ci.log) |
| 21:38:41 | 21:40:17 | 96 | 0 | [196-final-node22-ci](196-final-node22-ci.log) |
| 21:39:17 | 21:39:17 | 0 | 0 | [197-release-blind-kits](197-release-blind-kits.log) |
| 21:39:47 | 21:39:50 | 3 | 0 | [198-closing-inventory-preflight](198-closing-inventory-preflight.log) |
| 21:39:50 | 21:39:51 | 1 | 0 | [199-archive-redaction-preflight](199-archive-redaction-preflight.log) |
| 21:40:16 | 21:40:16 | 0 | 0 | [200-source-reconstruction-preflight](200-source-reconstruction-preflight.log) |
| 21:40:16 | 21:40:17 | 1 | 0 | [201-historical-handoff-verification](201-historical-handoff-verification.log) |
| 21:40:17 | 21:40:17 | 0 | 0 | [202-historical-meter-proof](202-historical-meter-proof.log) |
| 21:41:04 | 21:41:11 | 7 | 0 | [203-review-provenance-regression](203-review-provenance-regression.log) |
| 21:41:37 | 21:41:37 | 0 | 0 | [204-sync-final-review-validation](204-sync-final-review-validation.log) |
| 21:41:45 | 21:43:18 | 93 | 0 | [206-pinned-release-node25](206-pinned-release-node25.log) |
| 21:41:45 | 21:43:11 | 86 | 0 | [205-pinned-release-node22](205-pinned-release-node22.log) |
| 21:42:54 | 21:42:55 | 1 | 0 | [207-independent-cash-crossfoot](207-independent-cash-crossfoot.log) |
| 21:43:44 | 21:43:45 | 1 | 0 | [208-complete-report-layout](208-complete-report-layout.log) |
| 21:43:45 | 21:43:49 | 4 | 0 | [209-complete-report-render](209-complete-report-render.log) |
| 21:45:29 | 21:45:36 | 7 | 1 | [210-double-review-agreement-test](210-double-review-agreement-test.log) |
| 21:45:50 | 21:45:57 | 7 | 0 | [211-confirm-agreement-cli](211-confirm-agreement-cli.log) |
| 21:46:23 | 21:46:24 | 1 | 0 | [212-prepare-simulated-review-disagreements](212-prepare-simulated-review-disagreements.log) |
| 21:46:24 | 21:46:24 | 0 | 0 | [213-exercise-simulated-adjudication](213-exercise-simulated-adjudication.log) |
| 21:46:24 | 21:46:24 | 0 | 1 | [214-refuse-simulations-as-independent](214-refuse-simulations-as-independent.log) |
| 21:46:34 | 21:46:34 | 0 | 0 | [215-final-review-source-sync](215-final-review-source-sync.log) |
| 21:46:42 | 21:48:15 | 93 | 0 | [217-shipping-release-node25](217-shipping-release-node25.log) |
| 21:46:42 | 21:48:08 | 86 | 0 | [216-shipping-release-node22](216-shipping-release-node22.log) |
| 21:47:01 | 21:47:03 | 2 | 0 | [218-layout-contact-review](218-layout-contact-review.log) |
| 21:48:01 | 21:48:02 | 1 | 1 | [219-local-dependency-inventory](219-local-dependency-inventory.log) |
| 21:48:50 | 21:48:51 | 1 | 0 | [220-installed-dependency-inventory](220-installed-dependency-inventory.log) |
| 21:49:13 | 21:49:14 | 1 | 1 | [221-registry-metadata-sandbox](221-registry-metadata-sandbox.log) |
| 21:49:22 | 21:49:30 | 8 | 0 | [222-official-registry-advisories](222-official-registry-advisories.log) |
| 21:50:06 | 21:50:15 | 9 | 0 | [223-upstream-fix-versions](223-upstream-fix-versions.log) |
| 21:50:30 | 21:50:30 | 0 | 0 | [224-stage-dependency-policy](224-stage-dependency-policy.log) |
| 21:50:37 | 21:50:43 | 6 | 0 | [225-isolated-remediation-install](225-isolated-remediation-install.log) |
| 21:50:59 | 21:51:00 | 1 | 1 | [226-verify-apply-minimal-lock](226-verify-apply-minimal-lock.log) |
| 21:51:18 | 21:51:18 | 0 | 0 | [227-validate-generated-lock](227-validate-generated-lock.log) |
| 21:51:24 | 21:51:25 | 1 | 0 | [228-sync-local-runtime](228-sync-local-runtime.log) |
| 21:51:36 | 21:53:05 | 89 | 1 | [230-remediated-node25-release](230-remediated-node25-release.log) |
| 21:51:43 | 21:51:46 | 3 | 0 | [229-restage-patched-source](229-restage-patched-source.log) |
| 21:51:54 | 21:52:00 | 6 | 0 | [231-patched-node22-clean-install](231-patched-node22-clean-install.log) |
| 21:52:00 | 21:53:29 | 89 | 1 | [232-remediated-node22-release](232-remediated-node22-release.log) |
| 21:52:25 | 21:52:36 | 11 | 0 | [233-patched-production-runtime](233-patched-production-runtime.log) |
| 21:52:36 | 21:52:38 | 2 | 0 | [234-patched-dependency-inventory](234-patched-dependency-inventory.log) |
| 21:52:38 | 21:52:42 | 4 | 0 | [235-patched-public-advisories](235-patched-public-advisories.log) |
| 21:54:00 | 22:01:06 | 426 | 0 | [236-patched-seven-minute-soak](236-patched-seven-minute-soak.log) |
| 21:55:06 | 21:55:14 | 8 | 0 | [237-strict-historical-replay](237-strict-historical-replay.log) |
| 21:55:21 | 21:55:21 | 0 | 0 | [238-frozen-replay-stage](238-frozen-replay-stage.log) |
| 21:55:30 | 21:56:58 | 88 | 0 | [240-certify-release-node25](240-certify-release-node25.log) |
| 21:55:30 | 21:56:56 | 86 | 0 | [239-certify-release-node22](239-certify-release-node22.log) |
| 21:57:19 | 21:57:20 | 1 | 0 | [241-layout-qa-preflight](241-layout-qa-preflight.log) |
| 21:58:46 | 21:58:46 | 0 | 0 | [242-save-report-generator](242-save-report-generator.log) |
| 21:59:11 | 21:59:13 | 2 | 0 | [243-source-patch-review](243-source-patch-review.log) |
| 21:59:14 | 21:59:14 | 0 | 0 | [244-patch-redaction-review](244-patch-redaction-review.log) |
| 21:59:39 | 21:59:39 | 0 | 1 | [245-existing-report-links](245-existing-report-links.log) |
| 22:00:05 | 22:00:05 | 0 | 0 | [246-interim-run-catalog](246-interim-run-catalog.log) |
| 22:00:05 | 22:00:05 | 0 | 0 | [247-existing-links-recheck](247-existing-links-recheck.log) |
| 22:01:29 | 22:01:29 | 0 | 0 | [248-rounds-and-release-crosscheck](248-rounds-and-release-crosscheck.log) |
| 22:01:29 | 22:01:29 | 0 | 0 | [250-final-chinese-report](250-final-chinese-report.log) |
| 22:01:29 | 22:01:29 | 0 | 0 | [249-append-observed-results](249-append-observed-results.log) |
| 22:01:29 | 22:01:33 | 4 | 0 | [251-final-report-render](251-final-report-render.log) |
| 22:01:33 | 22:01:34 | 1 | 0 | [252-final-page-verification](252-final-page-verification.log) |
| 22:01:34 | 22:01:35 | 1 | 0 | [253-report-proof-images](253-report-proof-images.log) |
| 22:02:06 | 22:02:07 | 1 | 0 | [254-final-companion-checksums](254-final-companion-checksums.log) |
| 22:02:07 | 22:02:09 | 2 | 0 | [255-baseline-to-final-source](255-baseline-to-final-source.log) |
| 22:02:09 | 22:02:10 | 1 | 0 | [256-independently-reconstruct-release](256-independently-reconstruct-release.log) |
| 22:02:10 | 22:02:10 | 0 | 0 | [257-finish-report-link-checks](257-finish-report-link-checks.log) |
| 22:02:10 | 22:02:11 | 1 | 0 | [258-final-text-credential-check](258-final-text-credential-check.log) |
| 22:03:10 | 22:03:27 | 17 | 0 | [259-owner-archive-rehearsal](259-owner-archive-rehearsal.log) |
| 22:04:17 | 22:04:17 | 0 | 0 | [260-preserve-first-closing-receipts](260-preserve-first-closing-receipts.log) |
| 22:04:18 | 22:04:18 | 0 | 0 | [261-final-external-delivery-index](261-final-external-delivery-index.log) |
| 22:04:18 | 22:04:21 | 3 | 0 | [262-final-shippable-source-delta](262-final-shippable-source-delta.log) |
| 22:04:21 | 22:04:21 | 0 | 0 | [263-restore-final-source-by-digest](263-restore-final-source-by-digest.log) |
| 22:04:39 | 22:04:53 | 14 | 0 | [264-release-duplicate-temporary-installs](264-release-duplicate-temporary-installs.log) |
| 22:04:57 | 22:04:57 | 0 | 0 | [265-final-document-links](265-final-document-links.log) |
| 22:04:57 | 22:04:58 | 1 | 0 | [266-release-text-scan](266-release-text-scan.log) |
| 22:05:20 | 22:05:21 | 1 | 0 | [267-live-working-tree-release-pins](267-live-working-tree-release-pins.log) |
| 22:05:47 | 22:06:14 | 27 | 0 | [268-check-final-distribution-permissions](268-check-final-distribution-permissions.log) |

## Exact invocations

The execution context column records the sandbox scope, where captured. Instrumentation, one-time review decisions and public fetches outside the common command wrapper remain separately recorded in the activity journal.

| Run | Execution context | Command |
| --- | --- | --- |
| 00-baseline-tests | require_escalated | npm test |
| 01-operator-audit-build | workspace | npm run build |
| 02-operator-audit-integration | require_escalated | node --test dist/test/gateway-work-items.test.js |
| 03-evidence-workflow-build | workspace | npm run build |
| 04-evidence-workflow-build | workspace | npm run build |
| 05-evidence-workflow-build | workspace | npm run build |
| 06-evidence-workflow-suite | require_escalated | npm test |
| 07-paired-candidate-build | workspace | npm run build |
| 08-refund-correction-build | workspace | npm run build |
| 09-refund-correction-local-suite | require_escalated | npm test |
| 10-model-loopback-probe | workspace | curl --noproxy '*' --silent --show-error --max-time 3 http://127.0.0.1:11434/api/tags |
| 11-model-loopback-approved-probe | require_escalated | curl --noproxy '*' --silent --show-error --max-time 3 http://127.0.0.1:11434/api/tags |
| 12-simulated-witness-v2 | require_escalated | node dist/src/evaluate-payment-investigation.js --model qwen2.5:3b --variant witness-guided-v2 --simulated-review docs/evidence/payment-investigation-phase6-simulated-labels.json --output docs/evidence/2026-12-03-four-hour/12-simulated-witness-v2.json |
| 13-development-witness-v2 | require_escalated | node dist/src/evaluate-payment-investigation.js --model qwen2.5:3b --variant witness-guided-v2 --output docs/evidence/2026-12-03-four-hour/13-development-witness-v2.json |
| 14-supplier-core-build | workspace | npm run build |
| 15-supplier-tests-build | workspace | npm run build |
| 16-supplier-workflow | require_escalated | node --test dist/test/supplier-billing.test.js |
| 17-shadow-console-build | workspace | npm run build |
| 18-soak-preflight | require_escalated | node scripts/soak-supplier-billing.mjs --seconds 3 --interval-ms 250 --output docs/evidence/2026-12-03-four-hour/18-soak-preflight |
| 19-soak-preflight-corrected | require_escalated | node scripts/soak-supplier-billing.mjs --seconds 3 --interval-ms 250 --output docs/evidence/2026-12-03-four-hour/19-soak-preflight |
| 20-endurance-3h | require_escalated | node scripts/soak-supplier-billing.mjs --seconds 10800 --interval-ms 15000 --output docs/evidence/2026-12-03-four-hour/20-endurance-3h |
| 21-shadow-tests-build | workspace | npm run build |
| 22-shadow-and-admission | require_escalated | node --test dist/test/gateway-work-items.test.js |
| 23-fee-evaluation-build | workspace | npm run build |
| 24-fee-paired-qwen3b | require_escalated | node dist/src/evaluate-supplier-billing.js --model qwen2.5:3b --output docs/evidence/2026-12-03-four-hour/24-fee-paired-qwen3b.json |
| 25-procurement-spend-build | workspace | npm run build |
| 26-public-directory-sandbox | workspace | node scripts/read-circle-discovery.mjs --query research --output docs/evidence/2026-12-03-four-hour/26-circle-discovery.json |
| 27-public-directory-read | require_escalated | node scripts/read-circle-discovery.mjs --query research --output docs/evidence/2026-12-03-four-hour/27-circle-discovery.json |
| 28-procurement-tests-build | workspace | npm run build |
| 29-procurement-spend-integration | require_escalated | node --test dist/test/supplier-billing.test.js dist/test/supplier-procurement.test.js |
| 30-native-fee-source-hashes | workspace | shasum -a 256 src/supplier-fee-investigation.ts src/supplier-evaluation-cases.ts src/evaluate-supplier-billing.ts |
| 31-clause-eval-build | workspace | npm run build |
| 32-clause-eval-build-corrected | workspace | npm run build |
| 33-conditional-fee-qwen3b | require_escalated | node dist/src/evaluate-contract-questions.js --model qwen2.5:3b --output docs/evidence/2026-12-03-four-hour/33-conditional-fee-qwen3b.json |
| 34-pilot-build | workspace | npm run build |
| 35-local-model-manifest | require_escalated | ollama list |
| 36-conditional-fee-qwen7b | require_escalated | node dist/src/evaluate-contract-questions.js --model qwen2.5:7b --output docs/evidence/2026-12-03-four-hour/36-conditional-fee-qwen7b.json |
| 37-pilot-prepare | workspace | node dist/src/payment-operator-pilot-cli.js prepare --comparison docs/evidence/2026-12-03-four-hour/12-simulated-witness-v2.json --output docs/evidence/2026-12-03-four-hour/37-operator-pilot |
| 38-pilot-unenrolled | workspace | node dist/src/payment-operator-pilot-cli.js analyze --comparison docs/evidence/2026-12-03-four-hour/12-simulated-witness-v2.json --output docs/evidence/2026-12-03-four-hour/38-human-pilot-readiness.json |
| 39-pilot-tests-build | workspace | npm run build |
| 40-pilot-tests | workspace | node --test dist/test/payment-operator-pilot.test.js |
| 41-midpoint-regression | require_escalated | npm test |
| 42-recovery-diagnosis | require_escalated | node scripts/investigation-recovery-drill.mjs --output docs/evidence/2026-12-03-four-hour/42-recovery-diagnosis.json |
| 43-training-build | workspace | npm run build |
| 44-training-readiness | workspace | node dist/src/payment-training-export.js --output docs/evidence/2026-12-03-four-hour/44-training-readiness |
| 45-blank-review-handoff | workspace | node dist/src/payment-investigation-review-cli.js prepare --output docs/evidence/2026-12-03-four-hour/45-external-review-form.html |
| 46-enterprise-workflow-build | workspace | npm run build |
| 47-handoff-training-build | workspace | npm run build |
| 48-handoff-training-contract | require_escalated | node --test dist/test/supplier-billing.test.js dist/test/payment-operator-pilot.test.js dist/test/payment-training-export.test.js |
| 49-challenge-precommitment | workspace | shasum -a 256 benchmarks/supplier-contract-challenge-v1/cases.json src/conditional-fee-investigation.ts |
| 50-fee-challenge-build | workspace | npm run build |
| 51-training-regression | workspace | node --test dist/test/payment-training-export.test.js |
| 52-few-shot-development-3b | require_escalated | node dist/src/evaluate-contract-questions.js --variant few-shot --set development --model qwen2.5:3b --output docs/evidence/2026-12-03-four-hour/52-few-shot-development-3b.json |
| 53-few-shot-challenge-3b | require_escalated | node dist/src/evaluate-contract-questions.js --variant few-shot --set challenge --model qwen2.5:3b --output docs/evidence/2026-12-03-four-hour/53-few-shot-challenge-3b.json |
| 54-few-shot-challenge-7b | require_escalated | node dist/src/evaluate-contract-questions.js --variant few-shot --set challenge --model qwen2.5:7b --output docs/evidence/2026-12-03-four-hour/54-few-shot-challenge-7b.json |
| 55-acceptance-witness-build | workspace | npm run build |
| 56-enterprise-browser-acceptance | require_escalated | node scripts/enterprise-acceptance.mjs --output docs/evidence/2026-12-03-four-hour/56-enterprise-browser --model qwen2.5:3b --playwright-module /Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs --browser-executable '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' |
| 57-normalized-witness-build | workspace | npm run build |
| 58-identity-witness-and-finance | require_escalated | node --test dist/test/gateway-money-witness.test.js dist/test/supplier-billing.test.js |
| 59-durable-lease-build | workspace | npm run build |
| 60-real-advisory-crash | require_escalated | node scripts/advisory-crash-drill.mjs --output docs/evidence/2026-12-03-four-hour/60-real-advisory-crash.json |
| 61-distribution-build | workspace | npm run build |
| 62-distribution-verification | require_escalated | node --test dist/test/distribution-review.test.js |
| 63-explicit-fallback-build | workspace | npm run build |
| 64-fallback-billing-chronology | require_escalated | node --test dist/test/gateway-work-items.test.js dist/test/supplier-billing.test.js |
| 65-spend-feed-build | workspace | npm run build |
| 66-enterprise-acceptance-and-load | require_escalated | node scripts/enterprise-acceptance.mjs --output docs/evidence/2026-12-03-four-hour/66-enterprise-load --model qwen2.5:7b --load-seconds 60 --playwright-module /Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs --browser-executable '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' |
| 67-training-package-metadata | require_escalated | curl -fLsS --max-time 25 https://pypi.org/pypi/mlx-lm/json \| python3 -c 'import sys,json; print(json.load(sys.stdin)["info"]["version"])' |
| 67-training-weights-metadata | require_escalated | curl -fLsS --max-time 25 https://huggingface.co/api/models/mlx-community/Qwen2.5-0.5B-Instruct-4bit \| python3 -c 'import sys,json; x=json.load(sys.stdin); print(x["sha"],[f["rfilename"] for f in x["siblings"]])' |
| 68-training-venv | workspace | '/Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3' -m venv '/private/tmp/agenttreasury-training.GGLnD1cm/venv' |
| 69-isolated-training-install | require_escalated | '/private/tmp/agenttreasury-training.GGLnD1cm/venv/bin/python' -m pip --isolated install --index-url https://pypi.org/simple --no-cache-dir --only-binary=:all: --disable-pip-version-check mlx-lm==0.32.2 |
| 70-fetch-pinned-public-weights | require_escalated | '/Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3' scripts/fetch-contract-study-model.py --directory '/private/tmp/agenttreasury-training.GGLnD1cm/model' |
| 71-prepare-adapter-splits | workspace | python3 scripts/contract-adapter-data.py --output 'docs/evidence/2026-12-03-four-hour/71-synthetic-contract-study' |
| 72-pinned-ml-stack | workspace | '/private/tmp/agenttreasury-training.GGLnD1cm/venv/bin/python' -m pip list --format=freeze --disable-pip-version-check |
| 72-model-content-manifest | workspace | cat '/private/tmp/agenttreasury-training.GGLnD1cm/model/download-manifest.json' |
| 73-synthetic-qlora-training | require_escalated | env HF_HUB_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 TRANSFORMERS_OFFLINE=1 TOKENIZERS_PARALLELISM=false PYTHONUNBUFFERED=1 '/private/tmp/agenttreasury-training.GGLnD1cm/venv/bin/python' -m mlx_lm.lora --model '/private/tmp/agenttreasury-training.GGLnD1cm/model' --train --fine-tune-type lora --data 'docs/evidence/2026-12-03-four-hour/71-synthetic-contract-study/corpus' --adapter-path '/Users/slxx256/Desktop/web3 项目/outputs/AgentTreasury-Contract-Adapter-20261203' --seed 41471 --num-layers 4 --batch-size 2 --iters 180 --learning-rate 0.0001 --max-seq-length 384 --val-batches 10 --steps-per-eval 60 --steps-per-report 10 --save-every 60 --mask-prompt |
| 74-release-owned-qa-model | require_escalated | ollama stop qwen2.5:7b |
| 75-public-rpc-sandbox | workspace | node scripts/verify-archived-arc-batch.mjs --output docs/evidence/2026-12-03-four-hour/75-public-rpc-sandbox.json |
| 76-public-finalized-arc-verification | require_escalated | node scripts/verify-archived-arc-batch.mjs --output docs/evidence/2026-12-03-four-hour/76-public-finalized-arc.json |
| 77-held-out-adapter-vs-base | require_escalated | env HF_HUB_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 TRANSFORMERS_OFFLINE=1 TOKENIZERS_PARALLELISM=false '/private/tmp/agenttreasury-training.GGLnD1cm/venv/bin/python' scripts/score-contract-adapter.py --model '/private/tmp/agenttreasury-training.GGLnD1cm/model' --adapter '/Users/slxx256/Desktop/web3 项目/outputs/AgentTreasury-Contract-Adapter-20261203' --dataset 'docs/evidence/2026-12-03-four-hour/71-synthetic-contract-study' --output 'docs/evidence/2026-12-03-four-hour/77-contract-adapter-eval' |
| 78-common-adapter-grader-build | workspace | npm run build |
| 79-paired-regression-through-real-agent | workspace | node scripts/replay-contract-adapter.mjs --dataset 'docs/evidence/2026-12-03-four-hour/71-synthetic-contract-study' --scored 'docs/evidence/2026-12-03-four-hour/77-contract-adapter-eval' --output 'docs/evidence/2026-12-03-four-hour/79-verified-contract-traces.json' |
| 80-arc-canonical-block-fallback | require_escalated | node scripts/verify-archived-arc-batch.mjs --output docs/evidence/2026-12-03-four-hour/80-arc-canonical-block.json |
| 81-triage-build | workspace | npm run build |
| 82-routing-tests-build | workspace | npm run build |
| 83-named-routing-scope | require_escalated | node --test dist/test/gateway-work-items.test.js dist/test/supplier-billing.test.js dist/test/distribution-review.test.js |
| 84-arc-buyer-replay | require_escalated | node scripts/replay-arc-buyer-bill.mjs --output docs/evidence/2026-12-03-four-hour/84-arc-buyer-replay |
| 85-redis-download-preflight | workspace | curl -fLsS --proto =https --max-time 25 -o '/private/tmp/agenttreasury-redis-validation.QSMNOYnh/release.tar.gz' https://download.redis.io/releases/redis-7.4.12.tar.gz |
| 85b-redis-download-sandbox | workspace | curl -fLsS --proto '=https' --max-time 25 -o '/private/tmp/agenttreasury-redis-validation.QSMNOYnh/release.tar.gz' https://download.redis.io/releases/redis-7.4.12.tar.gz |
| 86-redis-source | require_escalated | curl -fLsS --proto '=https' --max-time 60 -o '/private/tmp/agenttreasury-redis-validation.QSMNOYnh/release.tar.gz' https://download.redis.io/releases/redis-7.4.12.tar.gz |
| 87-atomic-admission-build | workspace | npm run build |
| 88-model-pressure-build | workspace | npm run build |
| 89-redis-verified-extract | workspace | python3 -c 'import sys,hashlib,tarfile; from pathlib import Path; d=Path(sys.argv[1]); p=d/"release.tar.gz"; h=hashlib.sha256(p.read_bytes()).hexdigest(); assert h=="56588ee1648539556f2b6cf4e873e3734afbbe40fa952fec2fcd6b6d7dae2924"; print("Redis 7.4.12 SHA256",h); t=tarfile.open(p); t.extractall(d,filter="data"); t.close()' '/private/tmp/agenttreasury-redis-validation.QSMNOYnh' |
| 90-temporary-redis-build | workspace | make -C '/private/tmp/agenttreasury-redis-validation.QSMNOYnh/redis-7.4.12' -j2 MALLOC=libc REDIS_CFLAGS= REDIS_LDFLAGS= redis-server |
| 90-admission-regressions | require_escalated | node --test dist/test/gateway-work-items.test.js |
| 91-live-redis-fault-recovery | require_escalated | node scripts/test-disposable-redis.mjs --server-binary '/private/tmp/agenttreasury-redis-validation.QSMNOYnh/redis-7.4.12/src/redis-server' |
| 92-service-identity-build | workspace | npm run build |
| 93-identity-regressions | require_escalated | node --test dist/test/operator-service-identity.test.js dist/test/gateway-work-items.test.js |
| 94-second-profile-preflight | require_escalated | node scripts/soak-supplier-billing.mjs --profile enterprise --seconds 2 --interval-ms 300 --output docs/evidence/2026-12-03-four-hour/94-second-profile |
| 95-service-expiry-fix-build | workspace | npm run build |
| 96-identity-expiry-repeat | require_escalated | node --test dist/test/operator-service-identity.test.js |
| 96-enterprise-profile-repeat | require_escalated | node scripts/soak-supplier-billing.mjs --profile enterprise --seconds 2 --interval-ms 300 --output docs/evidence/2026-12-03-four-hour/96-second-profile |
| 97-90min-scope-service-endurance | require_escalated | node scripts/soak-supplier-billing.mjs --profile enterprise --seconds 5400 --interval-ms 12000 --output docs/evidence/2026-12-03-four-hour/97-enterprise-90m |
| 98-conditional-replies-build | workspace | npm run build |
| 99-reply-workflow-build | workspace | npm run build |
| 100-midpoint-entire-suite | require_escalated | npm test |
| 101-replication-tools-preflight | workspace | curl -fLsS --max-time 20 -o '/private/tmp/agenttreasury-online-backup.dYa6XkKH/source.tar.bz2' https://ftp.postgresql.org/pub/source/v18.6/postgresql-18.6.tar.bz2 |
| 102-postgres-official-source | require_escalated | curl -fLsS --proto '=https' --max-time 90 -o '/private/tmp/agenttreasury-online-backup.dYa6XkKH/source.tar.bz2' https://ftp.postgresql.org/pub/source/v18.6/postgresql-18.6.tar.bz2 |
| 103-console-regression-build | workspace | npm run build |
| 104-real-console-script-regression | workspace | node --test dist/test/finance-console-ui.test.js |
| 105-database-source-verification | workspace | python3 -c 'import sys,hashlib,tarfile; from pathlib import Path; d=Path(sys.argv[1]); p=d/"source.tar.bz2"; h=hashlib.sha256(p.read_bytes()).hexdigest(); assert h=="555610c24d53e4316da5b7d3fc25c279d96856d5e0e23ee308c328c5fa881d9f"; print("PostgreSQL 18.6 SHA256",h); t=tarfile.open(p); t.extractall(d,filter="data"); t.close()' '/private/tmp/agenttreasury-online-backup.dYa6XkKH' |
| 106-build-pg-client-tools | workspace | ./configure --without-icu --without-readline --without-zlib --prefix='/private/tmp/agenttreasury-online-backup.dYa6XkKH/prefix' && make -j2 -s -C src/backend generated-headers && make -j2 -s -C src/bin/pg_dump all |
| 107-serial-postgres-client-build | workspace | make -s -j1 -C src/port all && make -s -j1 -C src/common all && make -s -j1 -C src/interfaces/libpq all && make -s -j1 -C src/fe_utils all && make -s -j1 -C src/bin/pg_dump all |
| 108-original-agreement-build | workspace | npm run build |
| 109-agreement-and-reply-tests-build | workspace | npm run build |
| 110-verified-origins-and-replies | require_escalated | node --test dist/test/supplier-party-replies.test.js dist/test/supplier-billing.test.js |
| 111-private-postgres-client-install | workspace | make -s -C '/private/tmp/agenttreasury-online-backup.dYa6XkKH/postgresql-18.6/src/interfaces/libpq' install |
| 112-hot-backup-recovery | require_escalated | node scripts/enterprise-online-backup.mjs --output docs/evidence/2026-12-03-four-hour/112-online-restore --pg-dump '/private/tmp/agenttreasury-online-backup.dYa6XkKH/postgresql-18.6/src/bin/pg_dump/pg_dump' --pg-restore '/private/tmp/agenttreasury-online-backup.dYa6XkKH/postgresql-18.6/src/bin/pg_dump/pg_restore' |
| 113-canonical-hot-restore | require_escalated | node scripts/enterprise-online-backup.mjs --output docs/evidence/2026-12-03-four-hour/113-online-restore --pg-dump '/private/tmp/agenttreasury-online-backup.dYa6XkKH/postgresql-18.6/src/bin/pg_dump/pg_dump' --pg-restore '/private/tmp/agenttreasury-online-backup.dYa6XkKH/postgresql-18.6/src/bin/pg_dump/pg_restore' |
| 114-browser-verified-originals | require_escalated | node scripts/enterprise-acceptance.mjs --output docs/evidence/2026-12-03-four-hour/114-browser-and-replies --model qwen2.5:7b --playwright-module /Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs --browser-executable '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' |
| 115-stability-precommitment | workspace | shasum -a 256 scripts/contract-order-stability.mjs benchmarks/supplier-contract-challenge-v1/cases.json src/contract-evidence-planners.ts |
| 116-visible-inquiry-browser | require_escalated | node scripts/enterprise-acceptance.mjs --output docs/evidence/2026-12-03-four-hour/116-browser-and-replies --model qwen2.5:7b --playwright-module /Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs --browser-executable '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' |
| 117-paired-clause-stability | require_escalated | node scripts/contract-order-stability.mjs --output docs/evidence/2026-12-03-four-hour/117-conditional-stability --model qwen2.5:7b |
| 118-legacy-finance-build | workspace | npm run build |
| 119-real-concurrent-upgrade | require_escalated | node --test dist/test/enterprise-schema-upgrade.test.js dist/test/supplier-party-replies.test.js |
| 120-network-scoping-build | workspace | npm run build |
| 121-separate-network-ledgers | require_escalated | node --test dist/test/spend-network-boundary.test.js dist/test/supplier-billing.test.js dist/test/enterprise-schema-upgrade.test.js |
| 122-portable-evidence-build | workspace | npm run build |
| 123-portable-evidence-tests | require_escalated | node --test dist/test/supplier-party-replies.test.js dist/test/enterprise-schema-upgrade.test.js dist/test/spend-network-boundary.test.js |
| 124-full-enterprise-browser | require_escalated | node scripts/enterprise-acceptance.mjs --output docs/evidence/2026-12-03-four-hour/124-browser-fee-handoff --model qwen2.5:7b --playwright-module /Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs --browser-executable '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' |
| 125-release-profile-syntax | workspace | node --check scripts/soak-supplier-billing.mjs |
| 126-release-soak-preflight | require_escalated | node scripts/soak-supplier-billing.mjs --profile handoff --seconds 8 --interval-ms 350 --output docs/evidence/2026-12-03-four-hour/126-handoff-preflight |
| 127-full-database-regression | require_escalated | npm test |
| 128-handoff-80m-endurance | require_escalated | node scripts/soak-supplier-billing.mjs --profile handoff --seconds 4800 --interval-ms 13000 --output docs/evidence/2026-12-03-four-hour/128-handoff-80m |
| 129-restricted-reader-build | workspace | npm run build |
| 130-real-restricted-reader | require_escalated | node --test dist/test/supplier-party-replies.test.js dist/test/enterprise-schema-upgrade.test.js |
| 131-parameter-bound-reader | require_escalated | node --test dist/test/supplier-party-replies.test.js dist/test/enterprise-schema-upgrade.test.js |
| 132-recovery-client-build | workspace | make -s -C '/private/tmp/agenttreasury-online-backup.dYa6XkKH/postgresql-18.6/src/bin/pg_basebackup' all |
| 132-verify-backup-build | workspace | make -s -C '/private/tmp/agenttreasury-online-backup.dYa6XkKH/postgresql-18.6/src/bin/pg_verifybackup' all |
| 132-archived-wal-reader-build | workspace | make -s -C '/private/tmp/agenttreasury-online-backup.dYa6XkKH/postgresql-18.6/src/bin/pg_waldump' all |
| 133-install-pg_basebackup | workspace | make -s -C '/private/tmp/agenttreasury-online-backup.dYa6XkKH/postgresql-18.6/src/bin/pg_basebackup' install |
| 133-install-pg_verifybackup | workspace | make -s -C '/private/tmp/agenttreasury-online-backup.dYa6XkKH/postgresql-18.6/src/bin/pg_verifybackup' install |
| 133-install-pg_waldump | workspace | make -s -C '/private/tmp/agenttreasury-online-backup.dYa6XkKH/postgresql-18.6/src/bin/pg_waldump' install |
| 134-point-in-time-recovery | require_escalated | node scripts/enterprise-point-in-time-restore.mjs --output docs/evidence/2026-12-03-four-hour/134-physical-restore --pg-bin '/private/tmp/agenttreasury-online-backup.dYa6XkKH/prefix/bin' |
| 135-acl-preserving-backup | require_escalated | node scripts/enterprise-online-backup.mjs --output docs/evidence/2026-12-03-four-hour/135-online-restore-with-acls --pg-dump '/private/tmp/agenttreasury-online-backup.dYa6XkKH/postgresql-18.6/src/bin/pg_dump/pg_dump' --pg-restore '/private/tmp/agenttreasury-online-backup.dYa6XkKH/postgresql-18.6/src/bin/pg_dump/pg_restore' |
| 136-public-docs-protocol | workspace | shasum -a 256 benchmarks/public-fee-evidence-v1/cases.json scripts/public-fee-evidence-study.mjs src/contract-evidence-planners.ts |
| 137-public-fee-evidence | require_escalated | node scripts/public-fee-evidence-study.mjs --output docs/evidence/2026-12-03-four-hour/137-public-fee-docs --model qwen2.5:7b |
| 138-quantity-accounting-build | workspace | npm run build |
| 139-metered-fixture-build | workspace | npm run build |
| 140-real-meter-reconciliation | require_escalated | node --test dist/test/metered-fees.test.js dist/test/supplier-party-replies.test.js dist/test/supplier-billing.test.js |
| 141-report-layout-draft | workspace | '/Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3' '/private/tmp/agenttreasury-report.MRr55HIJ/build_report.py' --output '/private/tmp/agenttreasury-report.MRr55HIJ/preview.docx' |
| 142-report-render | workspace | '/Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3' '/Users/slxx256/.codex/plugins/cache/openai-primary-runtime/documents/26.1123.11515/skills/documents/render_docx.py' '/private/tmp/agenttreasury-report.MRr55HIJ/preview.docx' --output_dir '/private/tmp/agenttreasury-report.MRr55HIJ/render-draft' --emit_pdf |
| 143-quantity-capacity-build | workspace | npm run build |
| 144-quantity-web-7b | require_escalated | node scripts/enterprise-acceptance.mjs --output 'docs/evidence/2026-12-03-four-hour/144-metered-enterprise' --model qwen2.5:7b --playwright-module /Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs --browser-executable '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' |
| 145-capacity-test-build | workspace | npm run build |
| 146-quantity-cap-boundary | require_escalated | node --test dist/test/metered-fees.test.js |
| 147-register-meter-capacity | workspace | npm run build |
| 148-quantity-cap-boundary | require_escalated | node --test dist/test/metered-fees.test.js |
| 149-final-metered-browser | require_escalated | node scripts/enterprise-acceptance.mjs --output 'docs/evidence/2026-12-03-four-hour/149-enterprise-browser' --model qwen2.5:7b --playwright-module /Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs --browser-executable '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' |
| 150-source-routing-preregistration | workspace | shasum -a 256 benchmarks/supplier-source-routing-v1/cases.json benchmarks/public-fee-evidence-v1/cases.json benchmarks/supplier-contract-challenge-v1/cases.json |
| 151-expanded-source-build | workspace | npm run build |
| 152-real-7b-source-routing | require_escalated | node scripts/source-routing-study.mjs --output 'docs/evidence/2026-12-03-four-hour/152-source-routing' --model qwen2.5:7b |
| 153-draft-visual-index | workspace | '/Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3' -c 'from PIL import Image, ImageOps, ImageDraw import sys,pathlib p=pathlib.Path(sys.argv[1]) files=sorted(p.glob('"'"'page-*.png'"'"'),key=lambda f:int(f.stem.split('"'"'-'"'"')[-1])) for i in range(0,len(files),4):  out=Image.new('"'"'RGB'"'"',(990,1400),'"'"'#d5d7da'"'"')  for j,f in enumerate(files[i:i+4]):   img=Image.open(f).convert('"'"'RGB'"'"');img.thumbnail((482,680));out.paste(img,((j%2)*493+4,(j//2)*696+4))  out.save(p/('"'"'contact-'"'"'+str(i//4+1)+'"'"'.png'"'"')) print(len(files),Image.open(files[0]).size)' '/private/tmp/agenttreasury-report.MRr55HIJ/render-draft' |
| 154-font-path-render | workspace | env SAL_FONTPATH_PRIVATE='/System/Library/Fonts' FONTCONFIG_FILE='/private/tmp/agenttreasury-report.MRr55HIJ/fontconfig.xml' '/Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3' '/Users/slxx256/.codex/plugins/cache/openai-primary-runtime/documents/26.1123.11515/skills/documents/render_docx.py' '/private/tmp/agenttreasury-report.MRr55HIJ/preview.docx' --output_dir '/private/tmp/agenttreasury-report.MRr55HIJ/render-font' --emit_pdf |
| 156-final-wal-restore | require_escalated | node scripts/enterprise-point-in-time-restore.mjs --output 'docs/evidence/2026-12-03-four-hour/156-final-wal-restore' --pg-bin '/private/tmp/agenttreasury-online-backup.dYa6XkKH/prefix/bin' |
| 155-metered-online-backup | require_escalated | node scripts/enterprise-online-backup.mjs --output 'docs/evidence/2026-12-03-four-hour/155-metered-online-restore' --pg-dump '/private/tmp/agenttreasury-online-backup.dYa6XkKH/postgresql-18.6/src/bin/pg_dump/pg_dump' --pg-restore '/private/tmp/agenttreasury-online-backup.dYa6XkKH/postgresql-18.6/src/bin/pg_dump/pg_restore' |
| 157-recovery-and-source-tests-build | workspace | npm run build |
| 158-guard-and-routing-integration | require_escalated | node --test dist/test/operator-recovery-checkpoint.test.js dist/test/extended-fee-inquiry.test.js dist/test/gateway-migration-upgrade.test.js |
| 159-wal-cutover | require_escalated | node scripts/enterprise-point-in-time-restore.mjs --output 'docs/evidence/2026-12-03-four-hour/159-wal-cutover' --pg-bin '/private/tmp/agenttreasury-online-backup.dYa6XkKH/prefix/bin' |
| 160-neutral-source-routing | require_escalated | node scripts/source-routing-study.mjs --neutral-paragraphs --output 'docs/evidence/2026-12-03-four-hour/160-neutral-source-routing' --model qwen2.5:7b |
| 161-supplier-pilot-preparation | workspace | node scripts/supplier-operator-pilot.mjs prepare --comparison 'docs/evidence/2026-12-03-four-hour/160-neutral-source-routing' --output 'docs/evidence/2026-12-03-four-hour/161-supplier-operator-forms' |
| 162-blinded-supplier-browser | require_escalated | node scripts/rehearse-supplier-pilot.mjs --forms 'docs/evidence/2026-12-03-four-hour/161-supplier-operator-forms' --output 'docs/evidence/2026-12-03-four-hour/162-supplier-browser-rehearsal' --playwright-module /Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs --browser-executable '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' |
| 163-release-guard-build | workspace | npm run build |
| 165-final-online-restore | require_escalated | node scripts/enterprise-online-backup.mjs --output 'docs/evidence/2026-12-03-four-hour/165-final-online-restore' --pg-dump '/private/tmp/agenttreasury-online-backup.dYa6XkKH/postgresql-18.6/src/bin/pg_dump/pg_dump' --pg-restore '/private/tmp/agenttreasury-online-backup.dYa6XkKH/postgresql-18.6/src/bin/pg_dump/pg_restore' |
| 164-production-entry-cutover | require_escalated | node scripts/enterprise-point-in-time-restore.mjs --output 'docs/evidence/2026-12-03-four-hour/164-pinned-http-restore' --pg-bin '/private/tmp/agenttreasury-online-backup.dYa6XkKH/prefix/bin' |
| 166-training-mask-audit | workspace | env HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 TOKENIZERS_PARALLELISM=false '/private/tmp/agenttreasury-training.GGLnD1cm/venv/bin/python' scripts/audit-contract-training.py --data 'docs/evidence/2026-12-03-four-hour/71-synthetic-contract-study' --model '/private/tmp/agenttreasury-training.GGLnD1cm/model' --output 'docs/evidence/2026-12-03-four-hour/166-training-mask-audit.json' |
| 167-freeze-document-transfer | workspace | shasum -a 256 benchmarks/supplier-document-transfer-v1/cases.json 'docs/evidence/2026-12-03-four-hour/71-synthetic-contract-study/train-cases.json' 'docs/evidence/2026-12-03-four-hour/71-synthetic-contract-study/valid-cases.json' |
| 168-factorized-training-data | workspace | python3 scripts/factorized-document-study.py prepare --dataset 'docs/evidence/2026-12-03-four-hour/71-synthetic-contract-study' --output 'docs/evidence/2026-12-03-four-hour/168-factorized-training' |
| 169-factorized-qlora | require_escalated | env HF_HUB_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 TRANSFORMERS_OFFLINE=1 TOKENIZERS_PARALLELISM=false PYTHONUNBUFFERED=1 '/private/tmp/agenttreasury-training.GGLnD1cm/venv/bin/python' -m mlx_lm.lora --model '/private/tmp/agenttreasury-training.GGLnD1cm/model' --train --fine-tune-type lora --data 'docs/evidence/2026-12-03-four-hour/168-factorized-training/corpus' --adapter-path '/Users/slxx256/Desktop/web3 项目/outputs/AgentTreasury-Document-Adapter-20261203' --seed 41471 --num-layers 4 --batch-size 2 --iters 180 --learning-rate 0.0001 --max-seq-length 384 --val-batches 10 --steps-per-eval 60 --steps-per-report 10 --save-every 60 --mask-prompt |
| 170-archive-pilot-build | workspace | npm run build |
| 171-archive-pilot-gates | workspace | node --test dist/test/supplier-pilot-and-archive.test.js |
| 172-final-portfolio | require_escalated | npm run verify:portfolio -- --output 'docs/evidence/2026-12-03-four-hour/final-portfolio.json' |
| 173-factorized-25-case-transfer | require_escalated | env HF_HUB_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 TRANSFORMERS_OFFLINE=1 TOKENIZERS_PARALLELISM=false '/private/tmp/agenttreasury-training.GGLnD1cm/venv/bin/python' scripts/factorized-document-study.py score --dataset 'docs/evidence/2026-12-03-four-hour/71-synthetic-contract-study' --transfer benchmarks/supplier-document-transfer-v1/cases.json --model '/private/tmp/agenttreasury-training.GGLnD1cm/model' --adapter '/Users/slxx256/Desktop/web3 项目/outputs/AgentTreasury-Document-Adapter-20261203' --output 'docs/evidence/2026-12-03-four-hour/173-document-transfer' |
| 174-readable-font-layout | workspace | '/Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3' -c 'from PIL import Image, ImageOps, ImageDraw import sys,pathlib p=pathlib.Path(sys.argv[1]) files=sorted(p.glob('"'"'page-*.png'"'"'),key=lambda f:int(f.stem.split('"'"'-'"'"')[-1])) for i in range(0,len(files),4):  out=Image.new('"'"'RGB'"'"',(990,1400),'"'"'#d5d7da'"'"')  for j,f in enumerate(files[i:i+4]):   img=Image.open(f).convert('"'"'RGB'"'"');img.thumbnail((482,680));out.paste(img,((j%2)*493+4,(j//2)*696+4))  out.save(p/('"'"'contact-'"'"'+str(i//4+1)+'"'"'.png'"'"')) print(len(files),Image.open(files[0]).size)' '/private/tmp/agenttreasury-report.MRr55HIJ/render-font' |
| 175-metered-preflight | require_escalated | node scripts/soak-supplier-billing.mjs --profile metered --seconds 5 --interval-ms 200 --output 'docs/evidence/2026-12-03-four-hour/175-metered-preflight' |
| 176-metered-preflight | require_escalated | node scripts/soak-supplier-billing.mjs --profile metered --seconds 6 --interval-ms 200 --output 'docs/evidence/2026-12-03-four-hour/176-metered-preflight' |
| 177-release-metered-37m | require_escalated | node scripts/soak-supplier-billing.mjs --profile metered --seconds 2220 --interval-ms 10000 --output 'docs/evidence/2026-12-03-four-hour/177-metered-37m' |
| 178-node22-release-preflight | workspace | curl --fail --silent --show-error --max-time 12 https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt |
| 179-node22-release-checksums | require_escalated | curl --fail --silent --show-error --max-time 25 https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt |
| 180-pinned-node22-download | require_escalated | curl --fail --silent --show-error --retry 2 --max-time 100 --output '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64.tar.gz' 'https://nodejs.org/dist/v22.23.5/node-v22.23.5-darwin-arm64.tar.gz' |
| 181-clean-release-staging | workspace | '/Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3' 'docs/evidence/2026-12-03-four-hour/stage-clean-release.py' --archive '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64.tar.gz' --stage '/private/tmp/agenttreasury-node22.Isq0Uryv/project' --source '/Users/slxx256/Desktop/web3 项目/agenttreasury' --expected 'e7131995759b61a0170b646010d2ad35a5d37b4cb0d471f3e8317eac6f742f3d' --report 'docs/evidence/2026-12-03-four-hour/181-clean-release-source.json' |
| 182-clean-npm-ci-offline | workspace | env PATH='/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin' '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/bin/node' '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/lib/node_modules/npm/bin/npm-cli.js' ci --offline --no-audit --fund=false |
| 183-clean-locked-npm-install | require_escalated | env PATH='/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin' npm_config_userconfig=/dev/null '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/bin/node' '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/lib/node_modules/npm/bin/npm-cli.js' ci --registry=https://registry.npmjs.org --replace-registry-host=always --cache '/private/tmp/agenttreasury-node22.Isq0Uryv/npm-cache' --fetch-retries=1 --fetch-timeout=45000 --no-audit --fund=false |
| 184-pristine-node22-portfolio | require_escalated | env PATH='/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin' '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/bin/node' scripts/verify-portfolio.mjs --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/pristine-node22-portfolio.json' |
| 185-expanded-report-draft | workspace | '/Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3' '/private/tmp/agenttreasury-report.MRr55HIJ/build_report.py' --output '/private/tmp/agenttreasury-report.MRr55HIJ/expanded.docx' |
| 186-expanded-report-render | workspace | env SAL_FONTPATH_PRIVATE='/System/Library/Fonts' FONTCONFIG_FILE='/private/tmp/agenttreasury-report.MRr55HIJ/fontconfig.xml' '/Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3' '/Users/slxx256/.codex/plugins/cache/openai-primary-runtime/documents/26.1123.11515/skills/documents/render_docx.py' '/private/tmp/agenttreasury-report.MRr55HIJ/expanded.docx' --output_dir '/private/tmp/agenttreasury-report.MRr55HIJ/expanded-render' --emit_pdf |
| 187-packaged-node22 | require_escalated | env PATH='/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin' '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/bin/node' '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/verify-node-runtime.mjs' --project '/private/tmp/agenttreasury-node22.Isq0Uryv/project' --runtime '/private/tmp/agenttreasury-node22.Isq0Uryv/runtime' --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/187-packaged-node22' --cache '/private/tmp/agenttreasury-node22.Isq0Uryv/npm-cache' --npm '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/lib/node_modules/npm/bin/npm-cli.js' |
| 188-closing-node25-release | require_escalated | npm run verify:portfolio -- --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/closing-node25-portfolio.json' |
| 189-production-runtime-repeat | require_escalated | env PATH='/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin' '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/bin/node' '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/verify-node-runtime.mjs' --project '/private/tmp/agenttreasury-node22.Isq0Uryv/project' --runtime '/private/tmp/agenttreasury-node22.Isq0Uryv/189-production-runtime-repeat' --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/189-production-runtime-repeat' --cache '/private/tmp/agenttreasury-node22.Isq0Uryv/npm-cache' --npm '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/lib/node_modules/npm/bin/npm-cli.js' |
| 190-blind-supplier-review-forms | workspace | node scripts/supplier-operator-pilot.mjs prepare --comparison 'docs/evidence/2026-12-03-four-hour/160-neutral-source-routing' --output 'docs/evidence/2026-12-03-four-hour/190-external-review' |
| 191-pin-base-model | workspace | cp '/private/tmp/agenttreasury-training.GGLnD1cm/model/download-manifest.json' 'docs/evidence/2026-12-03-four-hour/base-training-weights.json' |
| 192-separate-reviewer-browser | require_escalated | node scripts/rehearse-supplier-pilot.mjs --forms 'docs/evidence/2026-12-03-four-hour/190-external-review' --output 'docs/evidence/2026-12-03-four-hour/192-external-review-rehearsal' --playwright-module /Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs --browser-executable '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' |
| 193-fresh-final-source | workspace | python3 'docs/evidence/2026-12-03-four-hour/stage-clean-release.py' --archive '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64.tar.gz' --stage '/private/tmp/agenttreasury-final-node22.dTWXzZcn/project' --source '/Users/slxx256/Desktop/web3 项目/agenttreasury' --report '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/193-release-source-index.json' --expected e7131995759b61a0170b646010d2ad35a5d37b4cb0d471f3e8317eac6f742f3d |
| 194-final-node22-cached-ci | workspace | env PATH='/private/tmp/agenttreasury-final-node22.dTWXzZcn/node-v22.23.5-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin' '/private/tmp/agenttreasury-final-node22.dTWXzZcn/node-v22.23.5-darwin-arm64/bin/npm' ci --offline --cache '/private/tmp/agenttreasury-node22.Isq0Uryv/npm-cache' --registry=https://registry.npmjs.org --replace-registry-host=always --no-audit --fund=false |
| 195-final-node25-ci | require_escalated | npm run verify:portfolio -- --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/final-node25-ci.json' |
| 196-final-node22-ci | require_escalated | env PATH='/private/tmp/agenttreasury-final-node22.dTWXzZcn/node-v22.23.5-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin' '/private/tmp/agenttreasury-final-node22.dTWXzZcn/node-v22.23.5-darwin-arm64/bin/npm' run verify:portfolio -- --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/final-node22-ci.json' |
| 197-release-blind-kits | workspace | python3 'docs/evidence/2026-12-03-four-hour/prepare-review-kits.py' --vault 'docs/evidence/2026-12-03-four-hour' --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/../outputs/AgentTreasury-Independent-Review-Kits' --manifest 'docs/evidence/2026-12-03-four-hour/197-handoff-kits.json' |
| 198-closing-inventory-preflight | workspace | python3 'docs/evidence/2026-12-03-four-hour/close-worktree.py' --evidence 'docs/evidence/2026-12-03-four-hour' --output '/private/tmp/agenttreasury-report.MRr55HIJ/inventory-check' |
| 199-archive-redaction-preflight | workspace | python3 'docs/evidence/2026-12-03-four-hour/scan-archive.py' --directory 'docs/evidence/2026-12-03-four-hour' --output 'docs/evidence/2026-12-03-four-hour/199-scan-before-source-patch.json' |
| 200-source-reconstruction-preflight | workspace | python3 'docs/evidence/2026-12-03-four-hour/verify-source-reconstruction.py' --source-index '/private/tmp/agenttreasury-report.MRr55HIJ/inventory-check/closing-source-files.json' --patch '/private/tmp/agenttreasury-report.MRr55HIJ/inventory-check/worktree-source.patch' --output 'docs/evidence/2026-12-03-four-hour/200-preflight-reconstructed.json' |
| 201-historical-handoff-verification | workspace | node dist/src/verify-supplier-handoff.js --input 'docs/evidence/2026-12-03-four-hour/124-browser-fee-handoff/internal-fee-handoff.json' --expected-receipt 81bcddb61d46c62861c293a45b43a71ef79fac1a7907a1c41d001ac70e606db2 |
| 202-historical-meter-proof | workspace | node dist/src/verify-supplier-handoff.js --input 'docs/evidence/2026-12-03-four-hour/149-enterprise-browser/quantity-handoff.json' --expected-receipt d2bd3fdf49c50940b1ffa45bd7f07d5a6b29f220e35d1f2751c13eff1e67b662 |
| 203-review-provenance-regression | workspace | npm run build && node --test dist/test/supplier-pilot-and-archive.test.js |
| 204-sync-final-review-validation | workspace | python3 -c 'import hashlib,shutil,sys; from pathlib import Path; target=Path(sys.argv[1]); for name in sys.argv[2:]:  p=Path(name); assert p.exists() and (target/p).exists(); shutil.copy2(p,target/p); print(name,hashlib.sha256((target/p).read_bytes()).hexdigest())' '/private/tmp/agenttreasury-final-node22.dTWXzZcn/project' scripts/supplier-operator-pilot.mjs test/supplier-pilot-and-archive.test.ts |
| 206-pinned-release-node25 | require_escalated | npm run verify:portfolio -- --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/pinned-release-node25.json' |
| 205-pinned-release-node22 | require_escalated | env PATH='/private/tmp/agenttreasury-final-node22.dTWXzZcn/node-v22.23.5-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin' '/private/tmp/agenttreasury-final-node22.dTWXzZcn/node-v22.23.5-darwin-arm64/bin/npm' run verify:portfolio -- --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/pinned-release-node22.json' |
| 207-independent-cash-crossfoot | workspace | python3 'docs/evidence/2026-12-03-four-hour/reconcile-published-invoice.py' --trial 'docs/evidence/2026-12-03-four-hour/149-enterprise-browser' --output 'docs/evidence/2026-12-03-four-hour/207-independent-invoice-reconciliation.json' |
| 208-complete-report-layout | workspace | '/Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3' '/private/tmp/agenttreasury-report.MRr55HIJ/build_report.py' --output '/private/tmp/agenttreasury-report.MRr55HIJ/release-layout.docx' |
| 209-complete-report-render | workspace | env SAL_FONTPATH_PRIVATE='/System/Library/Fonts' FONTCONFIG_FILE='/private/tmp/agenttreasury-report.MRr55HIJ/fontconfig.xml' '/Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3' '/Users/slxx256/.codex/plugins/cache/openai-primary-runtime/documents/26.1123.11515/skills/documents/render_docx.py' '/private/tmp/agenttreasury-report.MRr55HIJ/release-layout.docx' --output_dir '/private/tmp/agenttreasury-report.MRr55HIJ/release-layout-render' --emit_pdf |
| 210-double-review-agreement-test | workspace | npm run build && node --test dist/test/payment-investigation-review.test.js |
| 211-confirm-agreement-cli | workspace | npm run build && node --test dist/test/payment-investigation-review.test.js |
| 212-prepare-simulated-review-disagreements | workspace | python3 'docs/evidence/2026-12-03-four-hour/rehearse-payment-agreement.py' --input 'docs/evidence/payment-investigation-phase6-simulated-labels.json' --output 'docs/evidence/2026-12-03-four-hour/212-alternate-simulation.json' |
| 213-exercise-simulated-adjudication | workspace | node dist/src/payment-investigation-review-cli.js compare --simulated --review 'docs/evidence/payment-investigation-phase6-simulated-labels.json' --second 'docs/evidence/2026-12-03-four-hour/212-alternate-simulation.json' --output 'docs/evidence/2026-12-03-four-hour/213-simulated-agreement.json' |
| 214-refuse-simulations-as-independent | workspace | node dist/src/payment-investigation-review-cli.js compare --review 'docs/evidence/payment-investigation-phase6-simulated-labels.json' --second 'docs/evidence/2026-12-03-four-hour/212-alternate-simulation.json' --output 'docs/evidence/2026-12-03-four-hour/should-not-exist-independent.json' |
| 215-final-review-source-sync | workspace | python3 -c 'import hashlib,shutil,sys; from pathlib import Path; target=Path(sys.argv[1]); for name in sys.argv[2:]:  p=Path(name); assert p.exists() and (target/p).exists(); shutil.copy2(p,target/p); print(name,hashlib.sha256((target/p).read_bytes()).hexdigest())' '/private/tmp/agenttreasury-final-node22.dTWXzZcn/project' src/payment-investigation-review.ts src/payment-investigation-review-cli.ts test/payment-investigation-review.test.ts docs/payment-investigation-evaluation.md |
| 217-shipping-release-node25 | require_escalated | npm run verify:portfolio -- --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/shipping-node25.json' |
| 216-shipping-release-node22 | require_escalated | env PATH='/private/tmp/agenttreasury-final-node22.dTWXzZcn/node-v22.23.5-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin' '/private/tmp/agenttreasury-final-node22.dTWXzZcn/node-v22.23.5-darwin-arm64/bin/npm' run verify:portfolio -- --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/shipping-node22.json' |
| 218-layout-contact-review | workspace | '/Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3' -c 'from PIL import Image, ImageOps, ImageDraw import sys,pathlib p=pathlib.Path(sys.argv[1]) files=sorted(p.glob('"'"'page-*.png'"'"'),key=lambda f:int(f.stem.split('"'"'-'"'"')[-1])) for i in range(0,len(files),4):  out=Image.new('"'"'RGB'"'"',(990,1400),'"'"'#d5d7da'"'"')  for j,f in enumerate(files[i:i+4]):   img=Image.open(f).convert('"'"'RGB'"'"');img.thumbnail((482,680));out.paste(img,((j%2)*493+4,(j//2)*696+4))  out.save(p/('"'"'contact-'"'"'+str(i//4+1)+'"'"'.png'"'"')) print(len(files),Image.open(files[0]).size)' '/private/tmp/agenttreasury-report.MRr55HIJ/release-layout-render' |
| 219-local-dependency-inventory | workspace | '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/bin/node' '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/inventory-production-deps.mjs' --npm '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/lib/node_modules/npm/bin/npm-cli.js' --package '/private/tmp/agenttreasury-node22.Isq0Uryv/189-production-runtime-repeat' --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/219-runtime-inventory' |
| 220-installed-dependency-inventory | workspace | '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/bin/node' '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/inventory-production-deps.mjs' --npm '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/lib/node_modules/npm/bin/npm-cli.js' --package '/private/tmp/agenttreasury-node22.Isq0Uryv/189-production-runtime-repeat' --builder '/private/tmp/agenttreasury-final-node22.dTWXzZcn/project' --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/220-installed-components' |
| 221-registry-metadata-sandbox | workspace | '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/bin/node' '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/check-installed-advisories.mjs' --npm '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/lib/node_modules/npm/bin/npm-cli.js' --bom '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/220-installed-components/cyclonedx.json' --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/222-registry-findings.json' |
| 222-official-registry-advisories | require_escalated | '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/bin/node' '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/check-installed-advisories.mjs' --npm '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/lib/node_modules/npm/bin/npm-cli.js' --bom '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/220-installed-components/cyclonedx.json' --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/222-registry-findings.json' |
| 223-upstream-fix-versions | require_escalated | '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/bin/npm' view viem@latest version dependencies.ws --json --registry=https://registry.npmjs.org --fetch-retries=0 --cache '/private/tmp/agenttreasury-node22.Isq0Uryv/npm-cache' && '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/bin/npm' view ws@8.23.0 version dist.integrity --json --registry=https://registry.npmjs.org --fetch-retries=0 --cache '/private/tmp/agenttreasury-node22.Isq0Uryv/npm-cache' |
| 224-stage-dependency-policy | workspace | cp package.json '/private/tmp/agenttreasury-final-node22.dTWXzZcn/project/package.json' |
| 225-isolated-remediation-install | require_escalated | env PATH='/private/tmp/agenttreasury-final-node22.dTWXzZcn/node-v22.23.5-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin' '/private/tmp/agenttreasury-final-node22.dTWXzZcn/node-v22.23.5-darwin-arm64/bin/npm' install --ignore-scripts --registry=https://registry.npmjs.org --replace-registry-host=always --no-audit --fund=false --fetch-retries=1 --cache '/private/tmp/agenttreasury-node22.Isq0Uryv/npm-cache' |
| 226-verify-apply-minimal-lock | workspace | python3 -c 'import json,sys,shutil,hashlib;from pathlib import Path; new=Path(sys.argv[1]);old=Path("package-lock.json");a=json.loads(old.read_text());b=json.loads(new.read_text());diff=sorted(k for k in set(a["packages"])\|set(b["packages"]) if a["packages"].get(k)!=b["packages"].get(k));print("changed package entries",diff);assert diff==["node_modules/ws"];assert {k:v for k,v in a.items() if k!="packages"}=={k:v for k,v in b.items() if k!="packages"};v=b["packages"][diff[0]];assert v["version"]=="8.23.0" and v["integrity"]=="sha512-wCkmX8QMOrKjgO8HW2WyDbTSGeqkocxgDzS9iR79rEAexty6/2qzilx3Ag8Tqf9ykop3irLKle0MtVn5qjVnoQ==";print("previous",hashlib.sha256(old.read_bytes()).hexdigest(),"updated",hashlib.sha256(new.read_bytes()).hexdigest());shutil.copyfile(new,old)' '/private/tmp/agenttreasury-final-node22.dTWXzZcn/project/package-lock.json' |
| 227-validate-generated-lock | workspace | python3 -c 'import json,sys,shutil,hashlib;from pathlib import Path;new=Path(sys.argv[1]);old=Path("package-lock.json");a=json.loads(old.read_text());b=json.loads(new.read_text());assert a.keys()==b.keys() and a["packages"].keys()==b["packages"].keys();assert {k:v for k,v in a.items() if k!="packages"}=={k:v for k,v in b.items() if k!="packages"}; for k,v in a["packages"].items():  after=b["packages"][k];change={f for f in set(v)\|set(after) if v.get(f)!=after.get(f)};  if change:print(k,sorted(change));  if k!="node_modules/ws":assert change&lt;={"peer"};  else:assert change=={"version","resolved","integrity","peer"} and after["version"]=="8.23.0" and after["integrity"]=="sha512-wCkmX8QMOrKjgO8HW2WyDbTSGeqkocxgDzS9iR79rEAexty6/2qzilx3Ag8Tqf9ykop3irLKle0MtVn5qjVnoQ==" print("before",hashlib.sha256(old.read_bytes()).hexdigest(),"after",hashlib.sha256(new.read_bytes()).hexdigest());shutil.copyfile(new,old)' '/private/tmp/agenttreasury-final-node22.dTWXzZcn/project/package-lock.json' |
| 228-sync-local-runtime | workspace | env PATH='/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin' '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64/bin/npm' install --ignore-scripts --offline --registry=https://registry.npmjs.org --replace-registry-host=always --no-audit --fund=false --cache '/private/tmp/agenttreasury-node22.Isq0Uryv/npm-cache' |
| 230-remediated-node25-release | require_escalated | npm run verify:portfolio -- --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/remediated-node25.json' |
| 229-restage-patched-source | workspace | python3 'docs/evidence/2026-12-03-four-hour/stage-clean-release.py' --archive '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64.tar.gz' --stage '/private/tmp/agenttreasury-remediated22.qchNy4SG/project' --source '/Users/slxx256/Desktop/web3 项目/agenttreasury' --report '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/229-fixed-source-index.json' --expected e7131995759b61a0170b646010d2ad35a5d37b4cb0d471f3e8317eac6f742f3d |
| 231-patched-node22-clean-install | workspace | env PATH='/private/tmp/agenttreasury-remediated22.qchNy4SG/node-v22.23.5-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin' '/private/tmp/agenttreasury-remediated22.qchNy4SG/node-v22.23.5-darwin-arm64/bin/npm' ci --offline --cache '/private/tmp/agenttreasury-node22.Isq0Uryv/npm-cache' --registry=https://registry.npmjs.org --replace-registry-host=always --no-audit --fund=false |
| 232-remediated-node22-release | require_escalated | env PATH='/private/tmp/agenttreasury-remediated22.qchNy4SG/node-v22.23.5-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin' '/private/tmp/agenttreasury-remediated22.qchNy4SG/node-v22.23.5-darwin-arm64/bin/npm' run verify:portfolio -- --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/remediated-node22.json' |
| 233-patched-production-runtime | require_escalated | env PATH='/private/tmp/agenttreasury-remediated22.qchNy4SG/node-v22.23.5-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin' '/private/tmp/agenttreasury-remediated22.qchNy4SG/node-v22.23.5-darwin-arm64/bin/node' '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/verify-node-runtime.mjs' --project '/private/tmp/agenttreasury-remediated22.qchNy4SG/project' --runtime '/private/tmp/agenttreasury-remediated22.qchNy4SG/runtime' --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/233-patched-production-runtime' --cache '/private/tmp/agenttreasury-node22.Isq0Uryv/npm-cache' --npm '/private/tmp/agenttreasury-remediated22.qchNy4SG/node-v22.23.5-darwin-arm64/lib/node_modules/npm/bin/npm-cli.js' |
| 234-patched-dependency-inventory | workspace | '/private/tmp/agenttreasury-remediated22.qchNy4SG/node-v22.23.5-darwin-arm64/bin/node' '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/inventory-production-deps.mjs' --npm '/private/tmp/agenttreasury-remediated22.qchNy4SG/node-v22.23.5-darwin-arm64/lib/node_modules/npm/bin/npm-cli.js' --package '/private/tmp/agenttreasury-remediated22.qchNy4SG/runtime' --builder '/private/tmp/agenttreasury-remediated22.qchNy4SG/project' --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/234-patched-inventory' |
| 235-patched-public-advisories | require_escalated | '/private/tmp/agenttreasury-remediated22.qchNy4SG/node-v22.23.5-darwin-arm64/bin/node' '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/check-installed-advisories.mjs' --npm '/private/tmp/agenttreasury-remediated22.qchNy4SG/node-v22.23.5-darwin-arm64/lib/node_modules/npm/bin/npm-cli.js' --bom '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/234-patched-inventory/cyclonedx.json' --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/235-fixed-registry-findings.json' |
| 236-patched-seven-minute-soak | require_escalated | '/private/tmp/agenttreasury-remediated22.qchNy4SG/node-v22.23.5-darwin-arm64/bin/node' -p '"node="+process.version+" ws="+require("ws/package.json").version' && '/private/tmp/agenttreasury-remediated22.qchNy4SG/node-v22.23.5-darwin-arm64/bin/node' scripts/soak-supplier-billing.mjs --profile metered --seconds 420 --interval-ms 5000 --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/236-patched-metered-7m' |
| 237-strict-historical-replay | workspace | npm run build && node --test dist/test/batch-investigation-eval.test.js dist/test/gateway-exception-benchmark.test.js dist/test/investigation-dialogue-v2.test.js dist/test/investigation-dialogue.test.js |
| 238-frozen-replay-stage | workspace | cp test/frozen-dependencies.ts '/private/tmp/agenttreasury-remediated22.qchNy4SG/project/test/frozen-dependencies.ts' |
| 240-certify-release-node25 | require_escalated | npm run verify:portfolio -- --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/certified-node25.json' |
| 239-certify-release-node22 | require_escalated | env PATH='/private/tmp/agenttreasury-remediated22.qchNy4SG/node-v22.23.5-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin' '/private/tmp/agenttreasury-remediated22.qchNy4SG/node-v22.23.5-darwin-arm64/bin/npm' run verify:portfolio -- --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/docs/evidence/2026-12-03-four-hour/certified-node22.json' |
| 241-layout-qa-preflight | workspace | '/Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3' 'docs/evidence/2026-12-03-four-hour/inspect-report-layout.py' --pdf '/private/tmp/agenttreasury-report.MRr55HIJ/release-layout-render/release-layout.pdf' --docx '/private/tmp/agenttreasury-report.MRr55HIJ/release-layout.docx' --output 'docs/evidence/2026-12-03-four-hour/241-layout-preflight.json' |
| 242-save-report-generator | workspace | mkdir -p '/Users/slxx256/Desktop/web3 项目/agenttreasury/../outputs/AgentTreasury-Four-Hour-Report-Source' && cp '/private/tmp/agenttreasury-report.MRr55HIJ/build_report.py' '/Users/slxx256/Desktop/web3 项目/agenttreasury/../outputs/AgentTreasury-Four-Hour-Report-Source/build_report.py' |
| 243-source-patch-review | workspace | python3 'docs/evidence/2026-12-03-four-hour/close-worktree.py' --evidence 'docs/evidence/2026-12-03-four-hour' --output '/private/tmp/agenttreasury-report.MRr55HIJ/updated-source-preview' |
| 244-patch-redaction-review | workspace | python3 'docs/evidence/2026-12-03-four-hour/scan-archive.py' --directory '/private/tmp/agenttreasury-report.MRr55HIJ/updated-source-preview' --output 'docs/evidence/2026-12-03-four-hour/244-source-patch-redaction.json' |
| 245-existing-report-links | workspace | python3 'docs/evidence/2026-12-03-four-hour/validate-report-links.py' docs/enterprise-agent-spending.md docs/enterprise-engineering-report-2026-12-03.md |
| 246-interim-run-catalog | workspace | node scripts/audit-run-evidence.mjs catalog --directory 'docs/evidence/2026-12-03-four-hour' --output 'docs/evidence/2026-12-03-four-hour/run-index.md' |
| 247-existing-links-recheck | workspace | python3 'docs/evidence/2026-12-03-four-hour/validate-report-links.py' docs/enterprise-agent-spending.md docs/enterprise-engineering-report-2026-12-03.md |
| 248-rounds-and-release-crosscheck | workspace | python3 'docs/evidence/2026-12-03-four-hour/summarize-closure.py' --vault 'docs/evidence/2026-12-03-four-hour' --output 'docs/evidence/2026-12-03-four-hour/closeout-checks.json' |
| 250-final-chinese-report | workspace | '/Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3' '/Users/slxx256/Desktop/web3 项目/agenttreasury/../outputs/AgentTreasury-Four-Hour-Report-Source/build_report.py' --final --output '/Users/slxx256/Desktop/web3 项目/agenttreasury/../outputs/AgentTreasury-Four-Hour-Engineering-Report.docx' |
| 249-append-observed-results | workspace | python3 'docs/evidence/2026-12-03-four-hour/append-verified-results.py' --vault 'docs/evidence/2026-12-03-four-hour' --report docs/enterprise-engineering-report-2026-12-03.md |
| 251-final-report-render | workspace | env SAL_FONTPATH_PRIVATE='/System/Library/Fonts' FONTCONFIG_FILE='/private/tmp/agenttreasury-report.MRr55HIJ/fontconfig.xml' '/Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3' '/Users/slxx256/.codex/plugins/cache/openai-primary-runtime/documents/26.1123.11515/skills/documents/render_docx.py' '/Users/slxx256/Desktop/web3 项目/agenttreasury/../outputs/AgentTreasury-Four-Hour-Engineering-Report.docx' --output_dir '/private/tmp/agenttreasury-report.MRr55HIJ/final-render' --emit_pdf |
| 252-final-page-verification | workspace | '/Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3' 'docs/evidence/2026-12-03-four-hour/inspect-report-layout.py' --final --pdf '/private/tmp/agenttreasury-report.MRr55HIJ/final-render/AgentTreasury-Four-Hour-Engineering-Report.pdf' --docx '/Users/slxx256/Desktop/web3 项目/agenttreasury/../outputs/AgentTreasury-Four-Hour-Engineering-Report.docx' --output 'docs/evidence/2026-12-03-four-hour/252-final-report-qa.json' |
| 253-report-proof-images | workspace | '/Users/slxx256/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3' -c 'from PIL import Image, ImageOps, ImageDraw import sys,pathlib p=pathlib.Path(sys.argv[1]) files=sorted(p.glob('"'"'page-*.png'"'"'),key=lambda f:int(f.stem.split('"'"'-'"'"')[-1])) for i in range(0,len(files),4):  out=Image.new('"'"'RGB'"'"',(990,1400),'"'"'#d5d7da'"'"')  for j,f in enumerate(files[i:i+4]):   img=Image.open(f).convert('"'"'RGB'"'"');img.thumbnail((482,680));out.paste(img,((j%2)*493+4,(j//2)*696+4))  out.save(p/('"'"'contact-'"'"'+str(i//4+1)+'"'"'.png'"'"')) print(len(files),Image.open(files[0]).size)' '/private/tmp/agenttreasury-report.MRr55HIJ/final-render' && cp -R '/private/tmp/agenttreasury-report.MRr55HIJ/final-render' 'docs/evidence/2026-12-03-four-hour/253-reviewed-report-render' |
| 254-final-companion-checksums | workspace | python3 'docs/evidence/2026-12-03-four-hour/index-deliverables.py' --workspace '/Users/slxx256/Desktop/web3 项目/agenttreasury/..' --output 'docs/evidence/2026-12-03-four-hour/companion-deliverables.json' |
| 255-baseline-to-final-source | workspace | python3 'docs/evidence/2026-12-03-four-hour/close-worktree.py' --evidence 'docs/evidence/2026-12-03-four-hour' --output 'docs/evidence/2026-12-03-four-hour' |
| 256-independently-reconstruct-release | workspace | python3 'docs/evidence/2026-12-03-four-hour/verify-source-reconstruction.py' --source-index 'docs/evidence/2026-12-03-four-hour/closing-source-files.json' --patch 'docs/evidence/2026-12-03-four-hour/worktree-source.patch' --output 'docs/evidence/2026-12-03-four-hour/reconstructed-source.json' |
| 257-finish-report-link-checks | workspace | python3 'docs/evidence/2026-12-03-four-hour/validate-report-links.py' --pending-seal docs/enterprise-agent-spending.md docs/enterprise-engineering-report-2026-12-03.md && git diff --check |
| 258-final-text-credential-check | workspace | python3 'docs/evidence/2026-12-03-four-hour/scan-archive.py' --directory 'docs/evidence/2026-12-03-four-hour' --output 'docs/evidence/2026-12-03-four-hour/258-text-scan.json' |
| 259-owner-archive-rehearsal | workspace | python3 'docs/evidence/2026-12-03-four-hour/rehearse-owner-delivery.py' --vault 'docs/evidence/2026-12-03-four-hour' --node '/private/tmp/agenttreasury-remediated22.qchNy4SG/node-v22.23.5-darwin-arm64' --cache '/private/tmp/agenttreasury-node22.Isq0Uryv/npm-cache' |
| 260-preserve-first-closing-receipts | workspace | mkdir 'docs/evidence/2026-12-03-four-hour/pre-distribution-source-check' && cp 'docs/evidence/2026-12-03-four-hour/closing-source-files.json' 'docs/evidence/2026-12-03-four-hour/worktree-source.patch' 'docs/evidence/2026-12-03-four-hour/companion-deliverables.json' 'docs/evidence/2026-12-03-four-hour/reconstructed-source.json' 'docs/evidence/2026-12-03-four-hour/pre-distribution-source-check' |
| 261-final-external-delivery-index | workspace | python3 'docs/evidence/2026-12-03-four-hour/index-deliverables.py' --workspace '/Users/slxx256/Desktop/web3 项目/agenttreasury/..' --output 'docs/evidence/2026-12-03-four-hour/companion-deliverables.json' |
| 262-final-shippable-source-delta | workspace | python3 'docs/evidence/2026-12-03-four-hour/close-worktree.py' --evidence 'docs/evidence/2026-12-03-four-hour' --output 'docs/evidence/2026-12-03-four-hour' |
| 263-restore-final-source-by-digest | workspace | python3 'docs/evidence/2026-12-03-four-hour/verify-source-reconstruction.py' --source-index 'docs/evidence/2026-12-03-four-hour/closing-source-files.json' --patch 'docs/evidence/2026-12-03-four-hour/worktree-source.patch' --output 'docs/evidence/2026-12-03-four-hour/reconstructed-source.json' |
| 264-release-duplicate-temporary-installs | require_escalated | python3 -c 'import sys,shutil,subprocess;from pathlib import Path; roots=list(map(Path,sys.argv[1:])); for root in roots:  assert root.parent==Path("/private/tmp") and root.name in ["agenttreasury-final-node22.dTWXzZcn","agenttreasury-remediated22.qchNy4SG"] and root.is_dir() and not root.is_symlink();assert (root/"project/package-lock.json").is_file(); assert (root/"project/src").is_dir() and not (root/"project/.env").exists();  for rel in ["project/node_modules","runtime/node_modules","node-v22.23.5-darwin-arm64"]:   d=root/rel   if d.exists():    assert d.is_dir() and not d.is_symlink() and d.resolve()==d;kb=int(subprocess.check_output(["du","-sk",str(d)]).split()[0]);shutil.rmtree(d);print("Released temporary copy",d,kb,"KiB")' '/private/tmp/agenttreasury-final-node22.dTWXzZcn' '/private/tmp/agenttreasury-remediated22.qchNy4SG' |
| 265-final-document-links | workspace | python3 'docs/evidence/2026-12-03-four-hour/validate-report-links.py' --pending-seal docs/enterprise-agent-spending.md docs/enterprise-engineering-report-2026-12-03.md && git diff --check |
| 266-release-text-scan | workspace | python3 'docs/evidence/2026-12-03-four-hour/scan-archive.py' --directory 'docs/evidence/2026-12-03-four-hour' --output 'docs/evidence/2026-12-03-four-hour/266-archive-text-scan.json' |
| 267-live-working-tree-release-pins | workspace | python3 -c 'import hashlib,json,sys;from pathlib import Path;v=Path(sys.argv[1]);a,b=(json.load(open(v/x)) for x in ["certified-node22.json","certified-node25.json"]);assert a["passed"] and b["passed"] and a["files"]==b["files"] and a["tests"]==b["tests"];bad=[p for p,w in a["files"].items() if not Path(p).is_file() or hashlib.sha256(Path(p).read_bytes()).hexdigest()!=w];assert not bad,bad;h=json.load(open(v/"companion-deliverables.json"));assert all(hashlib.sha256((Path("..")/x["path"]).read_bytes()).hexdigest()==x["sha256"] for x in h["files"]);assert json.load(open("node_modules/ws/package.json"))["version"]=="8.23.0";print("Live repository matched",len(a["files"]),"certified digests; external companions matched",len(h["files"]),"digests; installed ws 8.23.0")' 'docs/evidence/2026-12-03-four-hour' |
| 268-check-final-distribution-permissions | workspace | python3 'docs/evidence/2026-12-03-four-hour/rehearse-owner-delivery.py' --vault 'docs/evidence/2026-12-03-four-hour' --node '/private/tmp/agenttreasury-node22.Isq0Uryv/node-v22.23.5-darwin-arm64' --cache '/private/tmp/agenttreasury-node22.Isq0Uryv/npm-cache' |

## Engineering findings

The following entries were explicitly added as findings or decisions at the time of work. See checkpoints.md and the engineering report for additional findings tied to tests.

- 2026-12-02 19:36:56 UTC — 
- 2026-12-02 20:03:57 UTC — 
- 2026-12-02 20:08:58 UTC — 
- 2026-12-02 20:20:04 UTC — 
- 2026-12-02 20:22:09 UTC — 
- 2026-12-02 20:26:24 UTC — 
- 2026-12-02 20:40:06 UTC — 
- 2026-12-02 20:43:15 UTC — 
- 2026-12-02 20:58:43 UTC — HTTP 500 on metered review: the new generated-column migration was on disk but missing from the explicit migration list; older non-metered flows were unaffected. Corrected registration and reran both suites.
- 2026-12-02 21:00:09 UTC — Count exact clause and document, cited observations, withheld amount, timing, cost. Keep the new planner opt-in regardless of score; separate fixture families and do not pool cases to claim external validity.
- 2026-12-02 21:08:54 UTC — The twelve new authored examples use the semantic paragraph id "operative" consistently. Document choice remains a real measurement, but joint paragraph-selection accuracy can be inflated. Keep the original result, run a prespecified neutral-ID/reordered diagnostic, and use only neutral IDs in any participant packet.
- 2026-12-02 21:09:16 UTC — For the 12 previously scored synthetic contrast cases, alternate swapping order in blocks of two, and replace both original paragraph IDs with p1,p2. Same methods and decisions, no prompt changes, report change and treat as a sensitivity check.
- 2026-12-02 21:15:41 UTC — Use original synthetic training and validation rows only; do deterministic product-heading grounding followed by five-way semantic document prediction. Fix optimizer, 180 steps, 4 QLoRA blocks, seed 41471, final checkpoint. One evaluation on the newly frozen 25-case author-labeled transfer set; report raw base vs adapted versus a lexical and simple unigram supervised baseline; do not deploy. Failure or abstention on non-unique product headings must be visible.
- 2026-12-02 21:46:34 UTC — Feature freeze after optional peer review agreement and preserved one-reviewer compatibility. Remaining work is release, endurance completion, evidence archiving and final report verification.

Journal records through the index cutoff: 1592. The outer seal includes later closeout events as well.
