# Exact UID unarchive on stock ACP

The archived member search offers an Unarchive button when member splitting is enabled. Query Members Search with one exact UID and its served `tablename=archive` choice. The native result identifies the selected UID and offers a separate confirmation route. Its confirmation lists the exact `uidarray[]`. The final form action supplies the operation and confirmation fields, and the body supplies the target UID and refreshed form hash. [Stock search controls][search-form] · [Stock selection][selection] · [Stock confirmation and effect][unarchive]

The local replay signs into stock ACP using the installed SDK. It submits the offered stock forms directly for one fictional UID. Independent native reads verify zero active matches and one archive match before dispatch, then the reverse after success. An independent database snapshot hashes the complete rows in all six member tables. All six rows move unchanged to active storage, and the bystander’s rows are preserved. [Replay case](../native-port/notice-cutoff/stock-lab/member-unarchive-research.mjs) · [Receipt](native-unarchive-stock-receipt.json)

In the separate collision case the fixture introduces a conflicting active profile row after the server offers confirmation. Native dispatch returns HTTP 503. It has already copied member, count and status rows, and all six rows remain in the archive. The confirmation alone cannot establish that the six-table move will complete. [Move order][move] · [Receipt](native-unarchive-stock-receipt.json)

## Replay

Use the [stock lab prerequisites](native-session-stock.md#replay) and the project’s pinned Node dependencies for HTML form parsing.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACP_SDK_SESSION=1 TSDM_NATIVE_NOTICE_ACK=1
for mode in 1 profile-collision; do
  TSDM_NATIVE_ACP_RESEARCH_UNARCHIVE="$mode" sh "$replay" "$archive" > "unarchive-$mode-sql.json"
  TSDM_NATIVE_ACP_RESEARCH_UNARCHIVE="$mode" TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > "unarchive-$mode-redis.json"
done
```

## Scope and trade-offs

- Exact selection limits the approved write to one UID. The stock confirmation still runs multiple database statements and offers no atomic six-table move. The official member search can establish membership placement. Only the independent database observation in this replay establishes every row’s placement and contents. [Move order][move]
- The harness creates an archived fixture by copying a known complete account and checks rows using hashes. This proves one stock unarchive path and a targeted failure with disposable data. The SDK opens the ACP session. The research harness handles the unarchive action and readback. A public installed SDK workflow, deployed schemas and privileges, conflicting login restoration and safe exact per-UID archiving remain open. The founder’s archive operation uses server-selected dormant members. [Archive operation][archive] · [Move order][move]

[search-form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/function.php#L55-L67
[selection]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/search.php#L67-L88
[unarchive]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/unarchive.php#L13-L82
[move]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_common_member_archive.php#L94-L109
[archive]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/membersplit/manage.php#L34-L54
