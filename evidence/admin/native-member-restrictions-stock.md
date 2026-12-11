# Native ACP member restrictions

The installed SDK reads the exact member’s Ban and group forms before requesting approval. It refreshes both under the same authorization, then sends one native Ban POST. It checks the stock receipt, restriction, exact member and operator history, credits-derived reassignment where applicable, and visible expiry terms. [SDK guide](../../docs/admin.md#native-acp-member-restrictions) · [Stock Ban form and handler][ban] · [Stock group form][group]

The disposable SQL and Redis forums exercise lock and unlock, timed posting and access restrictions and each lift, an indefinite restriction and lift, a timed restriction switch, an earlier extended-group expiry, a credits-based return from a different saved group, and a stored zero restoration group. Both verify stored role, history and account state, including the later main expiry and earlier aggregate expiry. Timed posting and access effects remove only the fixture’s target-authored reply-linked comments. Unrelated accounts and comment rows survive. [Acceptance replay](../native-port/notice-cutoff/stock-lab/member-restrictions-live-cases.mjs) · [Replay receipt](native-member-restrictions-stock-receipt.json)

Declined approval, a copied review, a missing acknowledgement, an indefinite request with visible timed terms, a changed group editor, and an ambiguous restoration group are covered before dispatch. The final replay deliberately loses its successful lock response. The SDK reports `uncertain`, rejects reuse of that review, and a fresh review discovers the lock. The package checks compile the public TypeScript example and exercise the native session and legacy admin consumers. The combined Miscellaneous cleanup regression covers a timed restriction switch.

## Replay

Use the [stock lab prerequisites](native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_NOTICE_ACK=1 TSDM_NATIVE_ACP_SDK_SESSION=1
TSDM_NATIVE_ACP_SDK_RESTRICTIONS=1 sh "$replay" "$archive" > restrictions-sql.json
TSDM_NATIVE_ACP_SDK_RESTRICTIONS=1 TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > restrictions-redis.json
TSDM_NATIVE_ACP_SDK_COMBINED=switch sh "$replay" "$archive" > combined-regression.json
node scripts/check-installed-admin.mjs "$archive"
npm run test:install -- "$archive"
```

## Trade-offs

- Both the preview and write require the operator to qualify the exact Ban and group editors. The extra reads expose the main expiry, selected restoration group and visible affected memberships. A copied, changed or consumed review requires discovery again.
- The SDK uses the stock calendar-day main expiry. It requires acknowledgement for retained visible timed terms and declines indefinite writes when such terms are visible. The raw fixture can see the earlier aggregate deadline and hidden stock restriction terms. Those records and production TSDM permissions require separate verification. [Stock expiry aggregation][expiry]
- Lifting a posting or access restriction requires one qualified credits-derived destination. Stock can retain a main term when its saved group is explicitly zero. The SDK declines an ambiguous visible restoration choice and verifies the returned group, role and main term.
- The workflow uses the same restriction and group proof as combined cleanup. The disposable observer verifies comment and exact timestamp effects, and uses an unaffected account for the final inbox check after locking the target. An ambiguous post-submit result consumes the approval even when the server applied the effect.

[ban]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/ban.php
[group]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/group.php
[expiry]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_forum.php
