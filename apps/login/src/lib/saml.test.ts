import { beforeEach, describe, expect, it, vi } from "vitest";
import { loginWithSAMLAndSession } from "./saml";
import * as sessionModule from "./session";
import * as zitadelModule from "./zitadel";

vi.mock("./session");
vi.mock("./zitadel");
vi.mock("./server/loginname");
vi.mock("@/lib/grpc/interceptors/error-classification", () => ({
  isClassifiedError: (error: unknown): boolean =>
    typeof error === "object" && error !== null && "code" in error && typeof (error as any).code === "number",
}));

vi.mock("@zitadel/client", () => ({
  Code: { FailedPrecondition: 9, PermissionDenied: 7, NotFound: 5 },
  ConnectError: class MockConnectError extends Error {
    code: number;
    rawMessage: string;
    constructor(msg: string, code: number) {
      super(msg);
      this.code = code;
      this.rawMessage = msg;
    }
  },
  create: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(() => Promise.resolve((key: string) => key)),
}));

describe("loginWithSAMLAndSession completion errors", () => {
  const sessionId = "session-123";
  const sessions: any[] = [
    { id: sessionId, factors: { user: { id: "user-123", loginName: "test@example.com", organizationId: "org-123" } } },
  ];
  const sessionCookies: any[] = [{ id: sessionId, token: "token-123", loginName: "test@example.com" }];

  const callLogin = () =>
    loginWithSAMLAndSession({
      serviceConfig: { baseUrl: "https://zitadel.example.com" },
      samlRequest: "saml-123",
      sessionId,
      sessions,
      sessionCookies,
    });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(sessionModule.isSessionValid).mockResolvedValue(true);
    vi.mocked(zitadelModule.getLoginSettings).mockResolvedValue({
      defaultRedirectUri: "https://hub.example.com",
    } as any);
  });

  it.each([
    ["already handled", "Errors.SAMLRequest.AlreadyHandled (COMMAND-ttPKNdAIFT)", 9],
    ["no longer existing", "Errors.SAMLRequest.NotExisting (COMMAND-GH3PVLSfXC)", 5],
  ])("shows the expired page for an %s request even when a defaultRedirectUri is set", async (_, message, code) => {
    const { ConnectError } = await import("@zitadel/client");
    vi.mocked(zitadelModule.createResponse).mockRejectedValue(new ConnectError(message, code));

    await expect(callLogin()).resolves.toEqual({ redirect: "/request-expired?organization=org-123" });
    expect(zitadelModule.getLoginSettings).not.toHaveBeenCalled();
  });

  it("keeps the defaultRedirectUri for other FailedPrecondition errors", async () => {
    const { ConnectError } = await import("@zitadel/client");
    vi.mocked(zitadelModule.createResponse).mockRejectedValue(
      new ConnectError("Errors.User.NotAllowedOrg (COMMAND-59ljd)", 9),
    );

    await expect(callLogin()).resolves.toEqual({ redirect: "https://hub.example.com" });
  });

  it("keeps /signedin for other FailedPrecondition errors without a defaultRedirectUri", async () => {
    const { ConnectError } = await import("@zitadel/client");
    vi.mocked(zitadelModule.createResponse).mockRejectedValue(
      new ConnectError("Errors.User.NotAllowedOrg (COMMAND-59ljd)", 9),
    );
    vi.mocked(zitadelModule.getLoginSettings).mockResolvedValue({} as any);

    const result = await callLogin();

    expect(result).toHaveProperty("redirect");
    if ("redirect" in result) {
      expect(result.redirect).toContain("/signedin?");
    }
  });
});
