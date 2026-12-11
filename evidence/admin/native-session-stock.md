# Native ACP session

The installed SDK accepts an ACP entry supplied by the forum, reads the stock login form, verifies the ordinary forum account, and sends the offered credentials only after approval. It reads the same entry again to establish access. Logout uses the authorized frame’s served link and verifies that the stock login prompt returns with the same ordinary account. The disposable fixture inspects `common_admincp_session` independently of the SDK. [SDK guide](../../docs/admin.md#native-acp-sessions) · [Discuz ACP initialization and logout][acp-core] · [Replay assertions](../native-port/notice-cutoff/stock-lab/account-cleanup-stock.mjs) · [Receipt](native-session-stock-receipt.json)

| Discuz X5 layout | SDK requests | Before discovery | After discovery | After login | After logout response | After readback |
| --- | ---: | --- | --- | --- | --- | --- |
| Separate ACP cookie, stock generic avatar, SQL | 13 | `[]` | `[]` | `[-1]` | `[]` | `[]` |
| Separate ACP cookie, UID-bearing avatar, SQL | 11 | `[]` | `[]` | `[-1]` | `[]` | `[]` |
| Separate ACP cookie, stock generic avatar, Redis | 13 | `[]` | `[]` | `[-1]` | `[]` | `[]` |
| Shared forum cookie, stock generic avatar, SQL | 13 | `[]` | `[0]` | `[-1]` | `[]` | `[0]` |

Brackets show the founder’s ACP session `errorcount` values. Each replay sent one approved credential POST and one approved logout GET. With either approval declined, the SDK sent zero additional requests. The transport allowed only the native ACP and ordinary forum identity routes. The separate-cookie layout issued an ACP cookie to the current founder and removed it at logout. The shared-cookie layout retained the ordinary cookie and recreated an unauthorized pending row on readback. [Session storage][sessions] · [Stock login template][login]

## Replay

Use Node 26, Docker Compose, OpenSSL and Discuz X5 `e5ccfa4cb134981ed7de1f7c0cd8f455224e213c`. The stock-lab checksum manifests verify the upstream files used by the fixture. The replay creates its own forum and accounts and deletes the Compose project when it exits.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
node scripts/check-installed-admin.mjs "$archive" > installed-admin.json
npm run test:install -- "$archive"
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACP_SDK_SESSION=1 TSDM_NATIVE_NOTICE_ACK=1
sh "$replay" "$archive" > acp-default.json
TSDM_NATIVE_ACP_IDENTIFIED_AVATAR=1 sh "$replay" "$archive" > acp-identified.json
TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > acp-redis.json
TSDM_NATIVE_ACP_SHARED_COOKIE=1 sh "$replay" "$archive" > acp-shared.json
```

The receipt captures each `sdkTrace` and its matching `sdkSessionState`, plus the package and fixture hashes. The installed admin checks run 59 controlled native session cases and 40 legacy admin cases and compile the packaged TypeScript examples. The broader SDK smoke checks the package surface and consumers. The replay reuses the notice fixture. Its ACP Ban and Members → Clean submissions are direct stock requests outside the SDK session trace. [Notice cleanup evidence](../native-port/notice-cutoff/account-cleanup.md)

## Trade-offs

- The generic X5 avatar exposes no UID. Qualifying that frame requires one extra fresh forum identity read and a host binding for the effective ACP cookie. The UID-bearing frame can qualify directly. Both paths require the host to track replacement of the ordinary session and the provenance of any separate ACP cookie. [Stock frame][frame] · [Panel code](../../src/forum-client/admin/native-panel.ts)
- Exact decoded account names, the stock frame and the served form shape bound credential submission to one member. Customized layouts, ambiguous display names, QR, and other browser challenges may require the native UI. The App-specific permission inventory and deployed TSDM behavior remain unverified. [Session code](../../src/forum-client/admin/native-session.ts)
- The SDK marks ACP GETs effectful because stock initialization can create or refresh session records. The verification reads affect the lifetime of those records. The shared-cookie login check can leave `errorcount=0` after a successful logout. The independent database observation immediately after the logout response verifies deletion before readback.
- Preparing and approving a same-member login uses fresh form and identity reads. An attempted login or logout consumes prior local grants, so a response the SDK cannot verify requires rediscovery before another effect.
- The replay layers its sign-in assertions onto the existing disposable notice lab and checks server state through the fixture database. This keeps the stock entry, credential handling and logout observable while leaving the production operator permissions and host cookie adapter out of scope.

[acp-core]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/class/class_core.php
[sessions]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_common_admincp_session.php
[login]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/discuzx5/admin/login.php
[frame]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/discuzx5/admin/main.php
