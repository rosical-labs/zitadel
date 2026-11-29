import { DynamicTheme } from "@/components/dynamic-theme";
import { Translated } from "@/components/translated";
import { getHubUrl } from "@/digisat/hub-url";
import { buttonClasses } from "@/digisat/ui/button-styles";
import { getServiceConfig } from "@/lib/service-url";
import { getBrandingSettings } from "@/lib/zitadel";
import { ClockIcon } from "lucide-react";
import { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("digisat.requestExpired");
  return { title: t("title") };
}

/**
 * The end of a sign-in whose auth request is already handled or expired: the app that started it cannot be
 * resolved any more, so the only way forward is the hub (the login settings' defaultRedirectUri), when one is set.
 * Design system EmptyState, like the no-access step.
 */
export default async function Page(props: { searchParams: Promise<Record<string | number | symbol, string | undefined>> }) {
  const searchParams = await props.searchParams;
  const organization = searchParams?.organization;

  const _headers = await headers();
  const { serviceConfig } = getServiceConfig(_headers);

  const branding = await getBrandingSettings({ serviceConfig, organization });
  const hubUrl = await getHubUrl(organization);

  return (
    <DynamicTheme branding={branding}>
      <div className="flex flex-col items-center gap-2 text-center" data-testid="request-expired">
        <div className="bg-warning-surface text-warning mb-2 flex size-12 items-center justify-center rounded-t-[12px] rounded-b-[4px]">
          <ClockIcon aria-hidden="true" className="size-5" strokeWidth={1.75} />
        </div>
        <h1 className="font-display text-lg leading-6 font-bold tracking-[-0.01em]">
          <Translated i18nKey="title" namespace="digisat.requestExpired" />
        </h1>
        <p className="text-muted-foreground max-w-[380px] text-sm leading-5">
          <Translated i18nKey="description" namespace="digisat.requestExpired" />
        </p>
        {hubUrl && (
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <a href={hubUrl} className={buttonClasses("primary", "lg")}>
              <Translated i18nKey="hub" namespace="digisat.requestExpired" />
            </a>
          </div>
        )}
      </div>
    </DynamicTheme>
  );
}
