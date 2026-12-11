# Native ACP exact post-comment cleanup

The installed SDK reads the exact author search and qualifies all-age, detailed results with the stock 20-row page size. It uses a read-only POST to search. After approval, it refreshes the ACP viewer and reviewed page and sends one removal POST, with an empty `cids` and only the selected `delete[]` values. It qualifies the iframe acknowledgment as text and searches every current result page for the expected count and selected-ID absence. [SDK guide](../../docs/admin.md#native-acp-post-comment-cleanup) · [Stock search][search] · [Stock submission][submit]

Both SQL and Redis qualify 43 initial records across three pages, then introduce one record to prove that a stale selection sends no removal. The replays approve batches of 19 from the second page, 20 from the new first page, and the final five. The last response is dropped after dispatch. The SDK reports `uncertain`, rejects reuse of that review and independently discovers an empty exact-author search. The raw database verifies that every batch removes only its selected IDs, including reply-linked and ordinary comments. Two unrelated comments and the unrelated post cache survive. The affected post cache row is removed. No TSDMApp request is made. [Acceptance replay](../native-port/notice-cutoff/stock-lab/member-postcomments-live-cases.mjs) · [Receipt](native-member-postcomments-stock-receipt.json)

## Replay

Use the [stock lab prerequisites](native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_NOTICE_ACK=1 TSDM_NATIVE_ACP_SDK_SESSION=1
TSDM_NATIVE_ACP_SDK_POSTCOMMENTS=1 sh "$replay" "$archive" > postcomments-sql.json
TSDM_NATIVE_ACP_SDK_POSTCOMMENTS=1 TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > postcomments-redis.json
node scripts/check-installed-admin.mjs "$archive"
npm run test:install -- "$archive"
```

## Trade-offs

- Exact author filters and stable IDs retain review and approval on each page. The SDK checks all current pages after each removal to qualify absence and count. Concurrent changes can invalidate the observation and require another review. The workflow offers no server-owned progress cursor or attribution.
- The SDK preserves the stock form's distinction between the read-only search POST and the approved deletion POST. It recognizes the stock trailing keyboard binding and iframe acknowledgment as text. It executes neither. The server still determines role and range permission. [Stock form][form] · [Submit button markup][button]
- The SDK verifies visible search state. The independent database checks exact deleted IDs and cache rows in disposable SQL and Redis fixtures. Production ACP markup, permissions and secondary thread or credit effects need separate evidence.

[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/postcomment/form.php#L47-L62
[search]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/postcomment/search.php#L42-L96
[submit]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/postcomment/submit.php#L13-L24
[button]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_admincp.php#L1113-L1133
