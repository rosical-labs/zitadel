import { beforeEach, describe, expect, it, vi } from "vitest";
import { loginWithOIDCAndSession } from "./oidc";
import * as loginnameModule from "./server/loginname";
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

describe("loginWithOIDCAndSession", () => {
  const mockServiceUrl = "https://zitadel.example.com";
  const mockAuthRequest = "auth-123";
  const mockSessionId = "session-123";

  let mockSessions: any[];
  let mockCookies: any[];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});

    mockSessions = [
      {
        id: mockSessionId,
        factors: {
          user: {
            id: "user-123",
            loginName: "test@example.com",
            organizationId: "org-123",
          },
          password: {
            verifiedAt: { seconds: BigInt(Math.floor(Date.now() / 1000)) },
          },
        },
      },
    ];

    mockCookies = [
      {
        id: mockSessionId,
        token: "token-123",
        loginName: "test@example.com",
        creationTs: new Date().toISOString(),
        expirationTs: new Date(Date.now() + 3600000).toISOString(),
        changeTs: new Date().toISOString(),
      },
    ];
  });

  it("should redirect to callback URL when session is valid", async () => {
    vi.mocked(sessionModule.isSessionValid).mockResolvedValue(true);
    vi.mocked(zitadelModule.createCallback).mockResolvedValue({
      callbackUrl: "https://app.example.com/callback",
    } as any);

    const result = await loginWithOIDCAndSession({
      serviceUrl: mockServiceUrl,
      authRequest: mockAuthRequest,
      sessionId: mockSessionId,
      sessions: mockSessions,
      sessionCookies: mockCookies,
    });

    expect(result).toEqual({ redirect: "https://app.example.com/callback" });
  });

  it("should redirect to re-authenticate when session is invalid", async () => {
    vi.mocked(sessionModule.isSessionValid).mockResolvedValue(false);
    vi.mocked(loginnameModule.sendLoginname).mockResolvedValue({
      redirect: "/password",
    });

    const result = await loginWithOIDCAndSession({
      serviceUrl: mockServiceUrl,
      authRequest: mockAuthRequest,
      sessionId: mockSessionId,
      sessions: mockSessions,
      sessionCookies: mockCookies,
    });

    expect(result).toEqual({ redirect: "/password" });
    expect(loginnameModule.sendLoginname).toHaveBeenCalledWith({
      loginName: "test@example.com",
      organization: "org-123",
      requestId: `oidc_${mockAuthRequest}`,
    });
  });

  it("should return error when session not found", async () => {
    const result = await loginWithOIDCAndSession({
      serviceUrl: mockServiceUrl,
      authRequest: mockAuthRequest,
      sessionId: "nonexistent",
      sessions: mockSessions,
      sessionCookies: mockCookies,
    });

    expect(result).toEqual({ error: "Session not found or invalid" });
  });

  it("should return error when cookie not found", async () => {
    vi.mocked(sessionModule.isSessionValid).mockResolvedValue(true);

    const result = await loginWithOIDCAndSession({
      serviceUrl: mockServiceUrl,
      authRequest: mockAuthRequest,
      sessionId: mockSessionId,
      sessions: mockSessions,
      sessionCookies: [],
    });

    expect(result).toEqual({ error: "Session not found or invalid" });
  });

  it("should handle error code 9 with default redirect", async () => {
    const { ConnectError } = await import("@zitadel/client");
    vi.mocked(sessionModule.isSessionValid).mockResolvedValue(true);
    vi.mocked(zitadelModule.createCallback).mockRejectedValue(new ConnectError("already handled", 9));
    vi.mocked(zitadelModule.getLoginSettings).mockResolvedValue({
      defaultRedirectUri: "https://default.example.com",
    } as any);

    const result = await loginWithOIDCAndSession({
      serviceUrl: mockServiceUrl,
      authRequest: mockAuthRequest,
      sessionId: mockSessionId,
      sessions: mockSessions,
      sessionCookies: mockCookies,
    });

    expect(result).toEqual({ redirect: "https://default.example.com" });
  });

  it("should redirect to /signedin when error code 9 and no default URI", async () => {
    const { ConnectError } = await import("@zitadel/client");
    vi.mocked(sessionModule.isSessionValid).mockResolvedValue(true);
    vi.mocked(zitadelModule.createCallback).mockRejectedValue(new ConnectError("already handled", 9));
    vi.mocked(zitadelModule.getLoginSettings).mockResolvedValue({} as any);

    const result = await loginWithOIDCAndSession({
      serviceUrl: mockServiceUrl,
      authRequest: mockAuthRequest,
      sessionId: mockSessionId,
      sessions: mockSessions,
      sessionCookies: mockCookies,
    });

    expect(result).toHaveProperty("redirect");
    if ("redirect" in result) {
      expect(result.redirect).toContain("/signedin");
      expect(result.redirect).toContain("loginName=test%40example.com");
      expect(result.redirect).toContain("organization=org-123");
    }
  });

  it("should return unknown error for non-code-9 errors", async () => {
    vi.mocked(sessionModule.isSessionValid).mockResolvedValue(true);
    vi.mocked(zitadelModule.createCallback).mockRejectedValue({
      code: 13,
      message: "Internal error",
    });

    const result = await loginWithOIDCAndSession({
      serviceUrl: mockServiceUrl,
      authRequest: mockAuthRequest,
      sessionId: mockSessionId,
      sessions: mockSessions,
      sessionCookies: mockCookies,
    });

    expect(result).toEqual({ error: "Unknown error occurred" });
  });

  it.each([
    ["Errors.User.GrantRequired (OIDC-foSyH49RvL)", "grantRequired"],
    ["Errors.User.ProjectRequired (OIDC-foSyH49RvL)", "projectRequired"],
  ])("should return a translated access denied error for %s", async (message, expectedKey) => {
    const { ConnectError } = await import("@zitadel/client");
    vi.mocked(sessionModule.isSessionValid).mockResolvedValue(true);
    vi.mocked(zitadelModule.createCallback).mockRejectedValue(new ConnectError(message, 7));

    const result = await loginWithOIDCAndSession({
      serviceConfig: { baseUrl: mockServiceUrl },
      authRequest: mockAuthRequest,
      sessionId: mockSessionId,
      sessions: mockSessions,
      sessionCookies: mockCookies,
    });

    // digisat: the access-denied result is marked for the no-access step
    expect(result).toEqual({ error: expectedKey, accessDenied: true });
  });

  it("should return unknown error for other permission denied errors", async () => {
    const { ConnectError } = await import("@zitadel/client");
    vi.mocked(sessionModule.isSessionValid).mockResolvedValue(true);
    vi.mocked(zitadelModule.createCallback).mockRejectedValue(new ConnectError("Errors.Token.Invalid (AUTH-7fs1e)", 7));

    const result = await loginWithOIDCAndSession({
      serviceConfig: { baseUrl: mockServiceUrl },
      authRequest: mockAuthRequest,
      sessionId: mockSessionId,
      sessions: mockSessions,
      sessionCookies: mockCookies,
    });

    expect(result).toEqual({ error: "Unknown error occurred" });
  });

  it("should reject javascript: defaultRedirectUri in FailedPrecondition path (XSS prevention)", async () => {
    const { ConnectError } = await import("@zitadel/client");
    vi.mocked(sessionModule.isSessionValid).mockResolvedValue(true);
    vi.mocked(zitadelModule.createCallback).mockRejectedValue(new ConnectError("already handled", 9));
    vi.mocked(zitadelModule.getLoginSettings).mockResolvedValue({
      defaultRedirectUri: "javascript:alert(document.cookie)",
    } as any);

    const result = await loginWithOIDCAndSession({
      serviceUrl: mockServiceUrl,
      authRequest: mockAuthRequest,
      sessionId: mockSessionId,
      sessions: mockSessions,
      sessionCookies: mockCookies,
    });

    // Should NOT redirect to the javascript: URI — must fall back to /signedin
    expect(result).toHaveProperty("redirect");
    if ("redirect" in result) {
      expect(result.redirect).not.toContain("javascript:");
      expect(result.redirect).toContain("/signedin");
    }
  });

  it("should reject data: defaultRedirectUri in FailedPrecondition path (XSS prevention)", async () => {
    const { ConnectError } = await import("@zitadel/client");
    vi.mocked(sessionModule.isSessionValid).mockResolvedValue(true);
    vi.mocked(zitadelModule.createCallback).mockRejectedValue(new ConnectError("already handled", 9));
    vi.mocked(zitadelModule.getLoginSettings).mockResolvedValue({
      defaultRedirectUri: "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
    } as any);

    const result = await loginWithOIDCAndSession({
      serviceUrl: mockServiceUrl,
      authRequest: mockAuthRequest,
      sessionId: mockSessionId,
      sessions: mockSessions,
      sessionCookies: mockCookies,
    });

    // Should NOT redirect to the data: URI — must fall back to /signedin
    expect(result).toHaveProperty("redirect");
    if ("redirect" in result) {
      expect(result.redirect).not.toContain("data:");
      expect(result.redirect).toContain("/signedin");
    }
  });
  describe("a request that is gone", () => {
    const callLogin = () =>
      loginWithOIDCAndSession({
        serviceConfig: { baseUrl: mockServiceUrl },
        authRequest: mockAuthRequest,
        sessionId: mockSessionId,
        sessions: mockSessions,
        sessionCookies: mockCookies,
      });

    beforeEach(() => {
      vi.mocked(sessionModule.isSessionValid).mockResolvedValue(true);
      vi.mocked(zitadelModule.getLoginSettings).mockResolvedValue({} as any);
    });

    it("sends an already handled auth request to the expired page, not /signedin", async () => {
      const { ConnectError } = await import("@zitadel/client");
      vi.mocked(zitadelModule.createCallback).mockRejectedValue(
        new ConnectError("Kimlik Doğrulama İsteği zaten işlenmiş (COMMAND-Sx208nt)", 9),
      );

      await expect(callLogin()).resolves.toEqual({ redirect: "/request-expired?organization=org-123" });
    });

    it("sends an auth request that no longer exists to the expired page", async () => {
      const { ConnectError } = await import("@zitadel/client");
      vi.mocked(zitadelModule.createCallback).mockRejectedValue(
        new ConnectError("Errors.AuthRequest.NotExisting (COMMAND-jae5P)", 5),
      );

      await expect(callLogin()).resolves.toEqual({ redirect: "/request-expired?organization=org-123" });
    });

    it.each([
      ["already handled", "Errors.AuthRequest.AlreadyHandled (COMMAND-Sx208nt)", 9],
      ["no longer existing", "Errors.AuthRequest.NotExisting (COMMAND-jae5P)", 5],
    ])("shows the expired page for an %s request even when a defaultRedirectUri is set", async (_, message, code) => {
      const { ConnectError } = await import("@zitadel/client");
      vi.mocked(zitadelModule.createCallback).mockRejectedValue(new ConnectError(message, code));
      vi.mocked(zitadelModule.getLoginSettings).mockResolvedValue({
        defaultRedirectUri: "https://hub.example.com",
      } as any);

      await expect(callLogin()).resolves.toEqual({ redirect: "/request-expired?organization=org-123" });
      expect(zitadelModule.getLoginSettings).not.toHaveBeenCalled();
    });

    it("keeps the defaultRedirectUri for other FailedPrecondition errors", async () => {
      const { ConnectError } = await import("@zitadel/client");
      vi.mocked(zitadelModule.createCallback).mockRejectedValue(
        new ConnectError("Errors.User.NotAllowedOrg (COMMAND-59ljd)", 9),
      );
      vi.mocked(zitadelModule.getLoginSettings).mockResolvedValue({
        defaultRedirectUri: "https://hub.example.com",
      } as any);

      await expect(callLogin()).resolves.toEqual({ redirect: "https://hub.example.com" });
    });

    it("keeps /signedin for other FailedPrecondition errors", async () => {
      const { ConnectError } = await import("@zitadel/client");
      vi.mocked(zitadelModule.createCallback).mockRejectedValue(
        new ConnectError("Errors.User.NotAllowedOrg (COMMAND-59ljd)", 9),
      );

      const result = await callLogin();

      expect(result).toHaveProperty("redirect");
      if ("redirect" in result) {
        expect(result.redirect).toContain("/signedin?");
      }
    });
  });
});
