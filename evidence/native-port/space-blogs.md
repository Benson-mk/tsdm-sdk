# Native blogs

The native space client reads a member’s blog list and selected article through ordinary `home.php?mod=space&do=blog` pages. It qualifies the article identifier and owner from the native document. It also opens the stock `spacecp&ac=blog` editor for plain-text publication. [SDK guide](../../docs/spaces.md#native-forum-mode) · [Stock blog views](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/space/blog.php) · [Stock blog editor](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/blog.php)

The replay uses two independent logins to verify empty and populated own and other-member lists, exact article detail, and native publication with public and owner-only privacy. It compares title, body, owner and privacy to primary rows. Public content appears to both sessions, and a private article stays out of the other member’s list and detail. Wrong-owner and missing destinations also withhold content.

The approved publication POST returns an article destination via the stock HTTP 301. The SDK qualifies the same-origin target, then reopens it and verifies the article ID, owner, title, body and selected privacy before confirming. Opaque, stale and conflicting destinations remain uncertain. The replay verifies that an unoffered privacy control cannot authorize a POST. [Installed replay](space-stock-lab/space-blog-cases.mjs) · [Receipt](space-blog-receipt.json)

```sh
sh evidence/native-port/space-stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz blog
```

The replay checks 57 observations over 28 native SDK requests and 12 independent browser-equivalent observations. The SDK trace uses zero App requests. The verified publication contract covers plain text with public and owner-only privacy. The deployment’s other privacy modes, browser challenges and rich editor controls have separate acceptance cases.

## Trade-offs

- Confirmation uses the host’s manually returned `Location` header and a fresh article read. Some browser transports hide that header and leave an uncertain receipt. The host can inspect the blog list in the same forum session.
- The target must display the original title, body and privacy. A changed or missing article can leave an uncertain result after a successful server write, so an uncertain result carries no authority to retry.
