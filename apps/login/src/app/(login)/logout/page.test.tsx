import { beforeEach, describe, expect, test, vi } from "vitest";
import Page from "./page";

const { redirect } = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

vi.mock("next/navigation", () => ({ redirect }));

vi.mock("@zitadel/client/node", () => ({ verifyJwt: vi.fn() }));

vi.mock("@/lib/zitadel", () => ({
  getBrandingSettings: vi.fn(),
  getDefaultOrg: vi.fn(),
  listSessions: vi.fn(),
}));

vi.mock("@/lib/cookies", () => ({ getAllSessionCookieIds: vi.fn() }));

vi.mock("@/lib/service-url", () => ({
  getServiceConfig: vi.fn(() => ({ serviceConfig: { baseUrl: "https://example.com" } })),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(() => new Headers()),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/components/dynamic-theme", () => ({ DynamicTheme: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/translated", () => ({ Translated: vi.fn(() => null) }));
vi.mock("@/components/sessions-clear-list", () => ({ SessionsClearList: vi.fn(() => null) }));

const RP_URI = "https://app.example.com/signed-out?state=abc";
const session = { id: "session-1", factors: { user: { loginName: "user@example.com" } } };

describe("logout page", () => {
  let verifyJwt: any;
  let listSessions: any;
  let getAllSessionCookieIds: any;

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});

    const node = await import("@zitadel/client/node");
    const zitadel = await import("@/lib/zitadel");
    const cookies = await import("@/lib/cookies");

    verifyJwt = vi.mocked(node.verifyJwt);
    listSessions = vi.mocked(zitadel.listSessions);
    getAllSessionCookieIds = vi.mocked(cookies.getAllSessionCookieIds);

    verifyJwt.mockResolvedValue({ post_logout_redirect_uri: RP_URI });
    listSessions.mockResolvedValue({ sessions: [] });
    getAllSessionCookieIds.mockResolvedValue([]);
    vi.mocked(zitadel.getBrandingSettings).mockResolvedValue({} as any);
    vi.mocked(zitadel.getDefaultOrg).mockResolvedValue(null as any);
  });

  test("returns to the RP when no session is left and the verified logout token carries the URI", async () => {
    await expect(
      Page({ searchParams: Promise.resolve({ logout_token: "signed.jwt", post_logout_redirect: RP_URI }) }),
    ).rejects.toThrow("NEXT_REDIRECT");

    // Absolute, passed through untouched (Next adds the base path only to root-relative paths).
    expect(redirect).toHaveBeenCalledWith(RP_URI);
  });

  test("returns to the RP when the session cookies point to sessions that are already gone", async () => {
    getAllSessionCookieIds.mockResolvedValue(["session-1"]);
    listSessions.mockResolvedValue({ sessions: [] });

    await expect(Page({ searchParams: Promise.resolve({ logout_token: "signed.jwt" }) })).rejects.toThrow("NEXT_REDIRECT");

    expect(redirect).toHaveBeenCalledWith(RP_URI);
  });

  test("shows the session list when a session is left", async () => {
    getAllSessionCookieIds.mockResolvedValue(["session-1"]);
    listSessions.mockResolvedValue({ sessions: [session] });

    const result = await Page({ searchParams: Promise.resolve({ logout_token: "signed.jwt" }) });

    expect(result).toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
  });

  test("shows the no-session message without a logout token, even with a post_logout_redirect query parameter", async () => {
    const result = await Page({ searchParams: Promise.resolve({ post_logout_redirect: "https://evil.example.com" }) });

    expect(result).toBeTruthy();
    expect(verifyJwt).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  test("shows the no-session message when the logout token does not verify", async () => {
    verifyJwt.mockRejectedValue(new Error("signature verification failed"));

    const result = await Page({
      searchParams: Promise.resolve({ logout_token: "forged.jwt", post_logout_redirect: "https://evil.example.com" }),
    });

    expect(result).toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
  });

  test("shows the no-session message when the verified token carries no URI", async () => {
    verifyJwt.mockResolvedValue({});

    const result = await Page({ searchParams: Promise.resolve({ logout_token: "signed.jwt" }) });

    expect(result).toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
  });

  test("does not redirect to an unsafe URI from the token", async () => {
    verifyJwt.mockResolvedValue({ post_logout_redirect_uri: "javascript:alert(1)" });

    const result = await Page({ searchParams: Promise.resolve({ logout_token: "signed.jwt" }) });

    expect(result).toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
  });
});
