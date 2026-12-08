import {
  createAccountClient,
  type LoginCredentials,
  type LoginForm,
  type ReadIdentityOptions,
  type SignInChallenge,
} from "tsdm-sdk";

type Client = ReturnType<typeof createAccountClient>;

function observe(challenge: SignInChallenge | undefined) {
  if (!challenge) return;
  const requestId: string | undefined = challenge.diagnostics?.requestId;
  switch (challenge.stage) {
    case "initial-identity":
    case "login-form": {
      const dispatch: "none" = challenge.loginDispatch;
      return { dispatch, requestId };
    }
    case "login-submit":
    case "final-identity": {
      const dispatch: "possible" = challenge.loginDispatch;
      return { dispatch, requestId };
    }
    default: {
      const unexpected: never = challenge;
      return unexpected;
    }
  }
}

export async function inspectSignIn(
  client: Client,
  form: LoginForm,
  credentials: LoginCredentials,
) {
  const initial = await client.readIdentity();
  const opened = await client.openLoginForm();
  const submitted = await client.submitLogin(form, credentials);
  const confirmation: ReadIdentityOptions = { stage: "final-identity" };
  const final = await client.readIdentity(confirmation);
  return [
    observe(initial.challenge),
    observe(opened.challenge),
    observe(submitted.challenge),
    observe(final.challenge),
  ];
}
