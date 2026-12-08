import {
  createAccountClient,
  type LoginCredentials,
  type LoginForm,
} from "tsdm-sdk";

type Client = ReturnType<typeof createAccountClient>;
const unreachable = (_value: never): never => {
  throw new Error("Unrecognised legacy result");
};

export async function identity(client: Client) {
  const result = await client.readIdentity();
  switch (result.kind) {
    case "member":
      return result.id;
    case "guest":
    case "invalid":
    case "session-changed":
    case "unavailable":
    case "rate-limited":
      return result.kind;
    default:
      return unreachable(result);
  }
}

export async function form(client: Client) {
  const result = await client.openLoginForm();
  switch (result.kind) {
    case "login-form":
      return result.needsVerificationImage;
    case "browser":
      return result.destination;
    case "invalid":
    case "session-changed":
    case "unavailable":
    case "rate-limited":
      return result.kind;
    default:
      return unreachable(result);
  }
}

export async function submit(
  client: Client,
  form: LoginForm,
  credentials: LoginCredentials,
) {
  const result = await client.submitLogin(form, credentials);
  switch (result.kind) {
    case "signed-in":
      return result.identity.id;
    case "refused":
    case "uncertain":
    case "invalid":
    case "session-changed":
    case "unavailable":
    case "rate-limited":
      return result.kind;
    default:
      return unreachable(result);
  }
}
