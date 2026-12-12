# Evidence needed from the batch-rating test forum

The maintained Flutter client records a November 12, 2026 fixture refresh from a test forum. The pinned access fixture reports `batchrate_version` `1.3.2`. This identifies the test response and gives the forum operator a version to look up. The production plugin revision and availability of that test instance remain unverified. [Client fixture refresh][refresh] · [Pinned access response][version]

All 37 pinned SDK inputs matched their hashes. The archived batch history, resume response and running detail identify the same batch. The creation sample identifies a different batch, the resume sample supplies no item rows, and the detail and undone-detail samples identify different batches. These App-projected records establish useful identifiers and state names. The native form, transaction order and independent readback still need a continuous trace. [SDK evidence and provenance](README.md) · [SDK hashes](pins.json) · [Fixture directory][fixtures]

The pinned stock Discuz tree has the plugin loader and ACP export tools. Its archive supplies no `batchrate` dispatcher or templates. The ACP export describes the plugin registration and configuration. Run the authorized plugin’s code, templates and migrations in a disposable forum to reproduce the write path. An operator can also record the trace against a private test instance when the code stays with the forum. This gives fewer options for independent reproduction. [Pinned Discuz tree][stock] · [Discuz packaging documentation][package] · [Stock ACP export][export]

Use a disposable eligible account, the exact offered board and posts, and a distinct ordinary ledger reader. Keep one alias per batch, item, member and post across the trace. Exercise preview and recalculation, approved creation, a resumed nonterminal and finishing step, history and result, and separate item and batch undo. Check the same identifiers throughout and verify affected and unrelated post-ledger rows independently. Omit cookies and form-token values. Record the plugin and Discuz revisions and the board’s rating policy. A test instance can qualify its own configuration. Deployed parity requires matching deployed evidence. [Native acceptance trace](native-source-audit.md#positive-acceptance-trace)

[refresh]: https://github.com/Carinoasd/tsdm_client/commit/297b626eabbd5e50898a37b99a9bf4f6488457e8
[version]: https://github.com/Carinoasd/tsdm_client/blob/02df67e39ded906def5b868e8f8311ba735b316c/test/data/tsdmapp_390/batchrate_info_can_r3.json#L1-L14
[fixtures]: https://github.com/Carinoasd/tsdm_client/tree/02df67e39ded906def5b868e8f8311ba735b316c/test/data/tsdmapp_390
[stock]: https://github.com/DiscuzTeam/DiscuzX/tree/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c
[export]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/plugins/export.php#L17-L92
[package]: https://open.dismall.com/?ac=document&page=dev_plugin
