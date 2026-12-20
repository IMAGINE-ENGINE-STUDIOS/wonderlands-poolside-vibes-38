/**
 * The plan a visitor built on /memberships, carried into registration.
 *
 * The PlanBuilder on the Memberships page links to
 * /contractor-registration?licenses=N&bidding=0|1. The redirect in App.tsx
 * forwards valid parameters to /auth, and AuthPage reads them here, shows
 * the visitor the plan they chose, and records it with the signup.
 *
 * The figures live here and only here. The Memberships page, the signup
 * panel and the Command Center display all import them from this file, so
 * the surfaces can never drift apart. Founder ruling 2026-12-20: the top
 * license is 499 dollars per seat for December only, then 899 dollars per
 * seat per month from January, until anything is changed. The December
 * saving against 899 is 400 dollars per seat, December only. Bidding is
 * 150 dollars a month on its own. The builder's range is 0 to 50 seats.
 */

export const PLAN_LICENSE_PRICE = 899;
export const PLAN_DECEMBER_PRICE = 499;
export const PLAN_DECEMBER_SAVING_PER_SEAT = 400;
export const PLAN_BIDDING_PRICE = 150;
export const PLAN_MAX_LICENSES = 50;

export interface ChosenPlan {
  licenses: number;
  bidding: boolean;
}

/** The money format every plan surface uses: whole numbers carry no decimals. */
export const planMoney = (n: number) =>
  n.toLocaleString("en-US", {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  });

/**
 * Read the chosen plan from a query string, defensively.
 *
 * Returns null when neither parameter is present (a direct arrival, which
 * behaves exactly as before), when any present parameter is malformed, and
 * when the plan is empty (zero licenses and no bidding). A parameter that
 * is absent while the other is present and valid falls back to the
 * builder's own floor for that half: zero licenses, or no bidding.
 */
export const parseChosenPlan = (
  search: string | URLSearchParams | null | undefined,
): ChosenPlan | null => {
  if (!search) return null;
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  const rawLicenses = params.get("licenses");
  const rawBidding = params.get("bidding");
  if (rawLicenses === null && rawBidding === null) return null;

  let licenses = 0;
  if (rawLicenses !== null) {
    if (!/^\d+$/.test(rawLicenses)) return null;
    licenses = Number(rawLicenses);
    if (!Number.isInteger(licenses) || licenses < 0 || licenses > PLAN_MAX_LICENSES) return null;
  }

  let bidding = false;
  if (rawBidding !== null) {
    if (rawBidding !== "0" && rawBidding !== "1") return null;
    bidding = rawBidding === "1";
  }

  if (licenses === 0 && !bidding) return null;
  return { licenses, bidding };
};
