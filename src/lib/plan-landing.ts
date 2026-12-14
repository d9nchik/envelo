import { currentMonthKey } from "@/domain/formatting";

const MOBILE_UA_REGEX =
  /iPhone|iPod|Android.*Mobile|Windows Phone|IEMobile|Opera Mini|Opera Mobi|BlackBerry|BB10|webOS|Mobile Safari/i;

/**
 * Matches Tailwind's `lg:` breakpoint (`1024px`), where Envelo switches between
 * `MobileBottomNav` (`< 1024px`) and desktop `AppSidebar` (`>= 1024px`).
 */
export const MOBILE_NAV_MAX_WIDTH_PX = 1023;

export function isMobileUserAgent(
  userAgent: string | null | undefined,
): boolean {
  if (!userAgent) return false;
  return MOBILE_UA_REGEX.test(userAgent);
}

export function isMobileRequestHeaders(headerList: {
  get(name: string): string | null;
}): boolean {
  if (headerList.get("sec-ch-ua-mobile")?.trim() === "?1") {
    return true;
  }
  return isMobileUserAgent(headerList.get("user-agent"));
}

export function isMobileClient(): boolean {
  if (typeof window === "undefined") return false;
  if (
    typeof navigator !== "undefined" &&
    isMobileUserAgent(navigator.userAgent)
  ) {
    return true;
  }
  if (typeof window.matchMedia === "function") {
    return window.matchMedia(`(max-width: ${MOBILE_NAV_MAX_WIDTH_PX}px)`)
      .matches;
  }
  return false;
}

export function getDefaultPlanPath(
  planId: string,
  options: { isMobile: boolean; monthKey?: string },
): string {
  if (options.isMobile) {
    return `/plans/${planId}/home`;
  }
  const ym = options.monthKey ?? currentMonthKey();
  return `/plans/${planId}/budget/${ym}`;
}

export function getClientDefaultPlanPath(
  planId: string,
  monthKey?: string,
): string {
  return getDefaultPlanPath(planId, {
    isMobile: isMobileClient(),
    monthKey,
  });
}
