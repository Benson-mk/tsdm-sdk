import {
  createForumClient,
  createMessageClient,
  type HomepageMessageCheck,
  type PrivateMessageForm,
  type PrivateMessagePrompt,
  createNoticeClient,
  type NoticeClientOptions,
  type ContentNode,
  type ForumTransport,
  type HostResponse,
  type NativeOnlineMembersResult,
  type ReadRetryAfter,
  type ThreadReadResult,
} from "tsdm-sdk";
// @ts-expect-error Historical write types are outside this installed contract.
import type { ThreadAttempt } from "tsdm-sdk";
// @ts-expect-error Historical runtime helpers are outside this installed contract.
import { postPermalink } from "tsdm-sdk";

const transport: ForumTransport = {
  async request(url): Promise<HostResponse> {
    return {
      status: 503,
      url,
      redirect: "none",
      contentType: "text/plain",
      body: "unavailable",
    };
  },
};
const client = createForumClient({ origin: "https://forum.test", transport });
const read: Promise<ThreadReadResult> = client.readThread(
  "https://forum.test/forum.php?mod=viewthread&tid=9199345",
);
const board = await client.readBoard(
  "https://forum.test/forum.php?mod=forumdisplay&fid=2",
  { previews: true },
);
const homepage = await client.readHomepage();
const roster: NativeOnlineMembersResult = await client.readNativeOnlineMembers({
  accountId: "31",
  scope: "friends",
});
if (roster.kind === "native-online-members") {
  const memberId: string | undefined = roster.members[0]?.id;
  void memberId;
}
// @ts-expect-error Selected UID lookup has no native online-list scope.
void client.readNativeOnlineMembers({ accountId: "31", scope: "uids" });
if (board.kind === "board") void board.board.threads[0]?.preview;
if (
  board.kind === "site-challenge" ||
  board.kind === "limited" ||
  board.kind === "permission"
) {
  const retry: ReadRetryAfter | undefined = board.diagnostics?.retryAfter;
  const requestId: string | undefined = board.diagnostics?.requestId;
  void [retry, requestId];
}
if (homepage.kind === "homepage") void homepage.homepage.activities;
if (homepage.kind === "limited") {
  // @ts-expect-error The homepage retains its original failure contract.
  void homepage.diagnostics;
}
const result = await read;
if (result.kind === "thread") {
  const post = result.thread.posts[0];
  if (post) {
    const url: string = post.url;
    const nodes: readonly ContentNode[] = post.content;
    void [url, nodes];
    // @ts-expect-error An effect-specific target is outside the installed read contract.
    void post.reportURL;
  }
}
// @ts-expect-error The installed facade has the qualified public reads.
void client.readPage;
// @ts-expect-error A compiler configured without DOM types has no document global.
void document;

declare const noticeOptions: NoticeClientOptions;
const noticeClient = createNoticeClient(noticeOptions);
const poll = await noticeClient.pollUnreadNotices({ since: 1793491200 });
const acknowledgement = await noticeClient.acknowledgeAllUnreadNotices(poll);
void acknowledgement;

const messaging = createMessageClient(noticeOptions);
const dialog = await messaging.openChatDialog("702", { confirm: true });
if (dialog.kind === "chat-dialog") {
  const form: PrivateMessageForm = dialog.send;
  void messaging.sendPrivateMessage(form, "Fake message", { confirm: true });
}
const prompt = await messaging.preparePrivateMessageAcknowledgement();
if (prompt.kind === "private-prompt") {
  const proof: PrivateMessagePrompt = prompt;
  void messaging.acknowledgePrivateMessagePrompt(proof, { confirm: true });
}
const check = await messaging.prepareHomepageMessageCheck();
if (check.kind === "homepage-check") {
  const proof: HomepageMessageCheck = check;
  void messaging.checkHomepageMessages(proof, { confirm: true });
}
