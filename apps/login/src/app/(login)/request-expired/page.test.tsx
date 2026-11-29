import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import Page from "./page";

vi.mock("@/digisat/hub-url", () => ({ getHubUrl: vi.fn() }));

vi.mock("@/lib/zitadel", () => ({ getBrandingSettings: vi.fn() }));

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
vi.mock("@/components/translated", () => ({
  Translated: ({ i18nKey, namespace }: { i18nKey: string; namespace: string }) => <span>{`${namespace}.${i18nKey}`}</span>,
}));

describe("request-expired page", () => {
  let getHubUrl: any;

  beforeEach(async () => {
    vi.clearAllMocks();
    const hub = await import("@/digisat/hub-url");
    const zitadel = await import("@/lib/zitadel");
    getHubUrl = vi.mocked(hub.getHubUrl);
    vi.mocked(zitadel.getBrandingSettings).mockResolvedValue({} as any);
  });

  afterEach(cleanup);

  test("offers the hub when the login settings have one", async () => {
    getHubUrl.mockResolvedValue("https://hub.digisat.cloud");

    render(await Page({ searchParams: Promise.resolve({ organization: "org-1" }) }));

    expect(getHubUrl).toHaveBeenCalledWith("org-1");
    expect(screen.getByText("digisat.requestExpired.title")).toBeInTheDocument();
    expect(screen.getByText("digisat.requestExpired.description")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "digisat.requestExpired.hub" })).toHaveAttribute(
      "href",
      "https://hub.digisat.cloud",
    );
  });

  test("shows no button without a hub", async () => {
    getHubUrl.mockResolvedValue(undefined);

    render(await Page({ searchParams: Promise.resolve({}) }));

    expect(screen.getByText("digisat.requestExpired.title")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
