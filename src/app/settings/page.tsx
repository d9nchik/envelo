import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { listUserPlans } from "@/server/services/plan.service";
import {
  getDefaultPlanPath,
  isMobileRequestHeaders,
} from "@/lib/plan-landing";
import {
  AccountSettingsClient,
  type SettingsTab,
} from "@/components/settings/AccountSettingsClient";

const VALID_TABS = new Set<SettingsTab>([
  "profile",
  "notifications",
  "security",
  "passkeys",
  "tokens",
  "admin",
  "perf",
]);

function safeReturnTo(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  // Prevent open redirects: must be a single leading slash internal path
  if (raw.startsWith("/") && !raw.startsWith("//") && !raw.includes("://")) {
    return raw;
  }
  return fallback;
}

export default async function AccountSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; returnTo?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const [plans, params, headerList] = await Promise.all([
    listUserPlans(user.id),
    searchParams,
    headers(),
  ]);

  const rawTab = params.tab as SettingsTab | undefined;
  const initialTab: SettingsTab =
    rawTab && VALID_TABS.has(rawTab) ? rawTab : "profile";

  const isMobile = isMobileRequestHeaders(headerList);
  const defaultReturn = plans[0]
    ? getDefaultPlanPath(plans[0].id, { isMobile })
    : "/plans";
  const returnTo = safeReturnTo(params.returnTo, defaultReturn);

  return (
    <AccountSettingsClient
      initialUser={user}
      plans={plans}
      initialTab={initialTab}
      returnTo={returnTo}
    />
  );
}
