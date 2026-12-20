import * as React from "react";
import { useState } from "react";
import { Helmet } from "react-helmet";
import { Link } from "react-router-dom";
import { Check, Minus, Plus } from "lucide-react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import designerShot from "@/assets/tools/designer-3d-ui.webp";
import studioShot from "@/assets/tools/studio-ui.webp";
import liveShot from "@/assets/tools/live-meeting-ui.webp";
import crmShot from "@/assets/tools/crm-ui.webp";
import documentsShot from "@/assets/tools/documents-ui.webp";
import websiteBuilderShot from "@/assets/tools/website-builder-ui.webp";
import landscapingBanner from "@/assets/banners/landscaping-banner.webp";
import saunaBanner from "@/assets/banners/sauna-banner.webp";
import socialiteWordmark from "@/assets/socialite/socialite-wordmark.webp.asset.json";

/**
 * Memberships — /memberships
 * The two ways a company works with Wonderlands World, in public, with
 * prices: the procurement bidding membership on its own, and the full
 * platform license per person. Page order, top to bottom: the Christmas
 * offer first, the two plans side by side in matching cards, the full
 * package with an image for every tool, the build your own plan section,
 * and a closing action. The license card leads with the Christmas price,
 * 449.50 dollars per license per month for the entire first year; the
 * regular price, 899 dollars per license per month after the first year,
 * is shown clearly beside it and is never the headline. Copy follows the
 * founder's standing rules: plain warm sentences, short lines, one
 * obvious action per section, and no dash characters anywhere in the
 * copy. No product prices appear here; the license prices are the
 * subject. Imagery is only the site's own: real screenshots of the tools
 * themselves, the homepage category banners, and the Socialite wordmark.
 */

const Eyebrow = ({ children }: { children: React.ReactNode }) => (
  <p className="text-[10px] uppercase tracking-[0.42em] text-muted-foreground">{children}</p>
);

const FeatureList = ({ items }: { items: string[] }) => (
  <ul className="space-y-3">
    {items.map((item) => (
      <li key={item} className="flex items-start gap-3 text-base leading-relaxed">
        <Check className="mt-1 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
        <span>{item}</span>
      </li>
    ))}
  </ul>
);

const money = (n: number) =>
  n.toLocaleString("en-US", {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  });

const PACKAGE_CARDS: { name: string; lines: string[]; src: string; alt: string; wordmark?: boolean }[] = [
  {
    name: "Design Studio",
    lines: ["Design projects in 2D and 3D."],
    src: designerShot,
    alt: "The Design Studio, showing a pool designed in 3D",
  },
  {
    name: "Product configuration",
    lines: ["Configure every product with your customer, piece by piece, exactly as it will be built."],
    src: studioShot,
    alt: "The Wonderlands Studio, where you configure products with your customer",
  },
  {
    name: "Live video tool",
    lines: ["Meet clients face to face and present designs on the call."],
    src: liveShot,
    alt: "Wonderlands Live, where you start and set up video meetings",
  },
  {
    name: "CRM",
    lines: ["Every client, payment, and job in one place."],
    src: crmShot,
    alt: "The CRM deals pipeline in the company workspace",
  },
  {
    name: "Quotes, invoices, and contracts",
    lines: [
      "Quotes and invoices are built for you automatically.",
      "Contracts come with digital signature. Your customer receives a link to sign.",
      "The signed document is stored, and your company keeps it.",
    ],
    src: documentsShot,
    alt: "Quotes and invoices in the company workspace",
  },
  {
    name: "Website builder",
    lines: ["Build unlimited websites and pages with any of our technologies."],
    src: websiteBuilderShot,
    alt: "The website builder, editing a company website",
  },
  {
    name: "Socialite",
    lines: ["The marketing and content suite. It plans and publishes your content."],
    src: socialiteWordmark.url,
    alt: "Socialite",
    wordmark: true,
  },
  {
    name: "Procurement platform",
    lines: ["Post your own projects and bid on projects other companies publish."],
    src: landscapingBanner,
    alt: "A finished landscaping project with palms and green lawns",
  },
  {
    name: "Dealer status",
    lines: [
      "Buy our pools, spas, saunas, and outdoor kitchens at dealer prices. Wonderlands distributes them to you, ready to sell and install.",
    ],
    src: saunaBanner,
    alt: "A sauna, one of the products our dealers sell",
  },
];

const LICENSE_PRICE = 899;
const CHRISTMAS_PRICE = 449.5;
const SAVING_PER_LICENSE = 5394;
const BIDDING_PRICE = 150;
const MAX_LICENSES = 50;

const PlanBuilder = () => {
  const [licenses, setLicenses] = useState(1);
  const [bidding, setBidding] = useState(false);

  const licenseFirstYear = licenses * CHRISTMAS_PRICE;
  const licenseAfterYear = licenses * LICENSE_PRICE;
  const saving = licenses * SAVING_PER_LICENSE;
  const totalFirstYear = licenseFirstYear + (bidding ? BIDDING_PRICE : 0);
  const totalAfterYear = licenseAfterYear + (bidding ? BIDDING_PRICE : 0);
  const empty = licenses === 0 && !bidding;

  return (
    <div className="grid gap-10 lg:grid-cols-2">
      <div className="space-y-10">
        <div>
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-muted-foreground">
            Step 1
          </p>
          <h3 className="mt-3 font-serif text-2xl leading-tight tracking-tight">
            How many people on your team need a license?
          </h3>
          <p className="mt-2 text-base leading-relaxed text-muted-foreground">
            One license is for one person. You can add more later.
          </p>
          <div className="mt-5 flex items-center gap-5">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-12 w-12"
              aria-label="One license less"
              onClick={() => setLicenses((n) => Math.max(0, n - 1))}
            >
              <Minus className="h-5 w-5" />
            </Button>
            <span className="min-w-[3ch] text-center font-serif text-5xl">{licenses}</span>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-12 w-12"
              aria-label="One license more"
              onClick={() => setLicenses((n) => Math.min(MAX_LICENSES, n + 1))}
            >
              <Plus className="h-5 w-5" />
            </Button>
            <span className="text-base text-muted-foreground">
              {licenses === 1 ? "license" : "licenses"}
            </span>
          </div>
        </div>

        <div>
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-muted-foreground">
            Step 2
          </p>
          <h3 className="mt-3 font-serif text-2xl leading-tight tracking-tight">
            Do you also want procurement bidding?
          </h3>
          <p className="mt-2 text-base leading-relaxed text-muted-foreground">
            Bidding costs 150 dollars a month. It stands alone, with no setup fee.
          </p>
          <label className="mt-5 flex cursor-pointer items-center gap-3 text-base">
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-primary"
              checked={bidding}
              onChange={(e) => setBidding(e.target.checked)}
            />
            <span>Yes, add bidding to my plan</span>
          </label>
        </div>
      </div>

      <div className="flex flex-col bg-muted/40 p-6 md:p-8">
        <p className="text-sm font-medium uppercase tracking-[0.2em] text-muted-foreground">
          Step 3
        </p>
        <h3 className="mt-3 font-serif text-2xl leading-tight tracking-tight">Your plan</h3>

        {empty ? (
          <p className="mt-6 text-base leading-relaxed">
            Choose at least one license, or add bidding.
          </p>
        ) : (
          <div className="mt-6 space-y-4 text-base leading-relaxed">
            {licenses > 0 && (
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span>
                  {licenses} {licenses === 1 ? "license" : "licenses"} in the first year, at
                  449.50 dollars for each license
                </span>
                <span className="font-medium">{money(licenseFirstYear)} dollars a month</span>
              </div>
            )}
            {bidding && (
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span>Bidding</span>
                <span className="font-medium">150 dollars a month</span>
              </div>
            )}
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border pt-4">
              <span className="font-medium">Total in the first year</span>
              <span className="font-serif text-3xl">{money(totalFirstYear)} dollars a month</span>
            </div>
            {licenses > 0 && (
              <p className="text-lg leading-relaxed">
                You save <span className="font-serif text-2xl">{money(saving)} dollars</span> in
                the first year.
              </p>
            )}
            {licenses > 0 && (
              <p className="text-muted-foreground">
                After the first year, you pay 899 dollars for each license.
              </p>
            )}
            <p className="text-muted-foreground">
              Your total after the first year is {money(totalAfterYear)} dollars a month.
            </p>
          </div>
        )}

        <div className="mt-auto pt-8">
          <Button asChild size="lg" className="w-full sm:w-auto">
            <Link to={`/contractor-registration?licenses=${licenses}&bidding=${bidding ? 1 : 0}`}>
              Register your company and start
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
};

const Memberships = () => {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <Helmet>
        <title>Memberships · Wonderlands World</title>
        <meta
          name="description"
          content="Two simple ways to work with Wonderlands World. Bid on projects for 150 dollars a month, or license the full platform for your team and save 5,394 dollars per license in the first year."
        />
      </Helmet>

      <Header />

      <main>
        {/* Header */}
        <section className="mx-auto max-w-[1200px] px-6 pb-12 pt-20 md:px-12 md:pt-28">
          <Eyebrow>Wonderlands World</Eyebrow>
          <h1 className="mt-6 font-serif text-4xl leading-tight tracking-tight md:text-6xl">
            Memberships
          </h1>
          <p className="mt-8 max-w-3xl text-base leading-relaxed text-muted-foreground md:text-lg">
            Welcome. There are two simple ways to work with Wonderlands. Pick the plan that fits
            your company today. You can start small and add more when you are ready.
          </p>
        </section>

        {/* Christmas offer */}
        <section className="bg-primary text-primary-foreground">
          <div className="mx-auto max-w-[1200px] px-6 py-16 md:px-12 md:py-20">
            <p className="text-[10px] uppercase tracking-[0.42em] text-primary-foreground/70">
              Christmas offer
            </p>
            <p className="mt-6">
              <span className="font-serif text-7xl leading-none md:text-8xl">5,394</span>{" "}
              <span className="text-2xl md:text-3xl">dollars saved</span>
            </p>
            <p className="mt-4 max-w-3xl text-lg leading-relaxed">
              You save 5,394 dollars on every license in the first year.
            </p>
            <p className="mt-2 max-w-3xl text-base leading-relaxed text-primary-foreground/85">
              You pay half price for the entire first year: 449.50 dollars per license per month.
              The full price is 899 dollars per license per month after the first year. This offer
              is for registered companies.
            </p>
            <div className="mt-8">
              <Button asChild size="lg" variant="secondary">
                <a href="#plans">See the plans</a>
              </Button>
            </div>
          </div>
        </section>

        {/* Plan cards */}
        <section id="plans" className="mx-auto max-w-[1200px] px-6 py-16 md:px-12 md:py-20">
          <Eyebrow>Two plans</Eyebrow>
          <h2 className="mt-4 font-serif text-3xl leading-tight tracking-tight md:text-4xl">
            Pick the plan that fits your company
          </h2>
          <div className="mt-10 grid gap-8 lg:grid-cols-2">
            <Card className="flex flex-col">
              <CardContent className="flex flex-1 flex-col p-8 md:p-10">
                <Eyebrow>For contractors and trades</Eyebrow>
                <h3 className="mt-4 font-serif text-3xl leading-tight tracking-tight">
                  Procurement Bidding Membership
                </h3>
                <p className="mt-6">
                  <span className="font-serif text-6xl leading-none md:text-7xl">150</span>{" "}
                  <span className="text-xl text-muted-foreground">dollars a month</span>
                </p>
                <p className="mt-4 text-base leading-relaxed text-muted-foreground">
                  It stands alone. There is no setup fee. No other subscription is required.
                </p>
                <div className="mt-8">
                  <FeatureList
                    items={[
                      "Post your own projects and receive quotes from other trades.",
                      "Bid on every project Wonderlands publishes.",
                      "Bidding is unlimited.",
                    ]}
                  />
                </div>
                <div className="mt-auto pt-10">
                  <Button asChild size="lg" className="w-full sm:w-auto">
                    <Link to="/procurement">Open the procurement platform</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card className="flex flex-col">
              <CardContent className="flex flex-1 flex-col p-8 md:p-10">
                <Eyebrow>For growing companies</Eyebrow>
                <h3 className="mt-4 font-serif text-3xl leading-tight tracking-tight">
                  The Full Platform License
                </h3>
                <p className="mt-6">
                  <span className="font-serif text-6xl leading-none md:text-7xl">449.50</span>{" "}
                  <span className="text-xl text-muted-foreground">
                    dollars per license per month
                  </span>
                </p>
                <p className="mt-4 text-base leading-relaxed">
                  Christmas offer price. You pay half price for the entire first year.
                </p>
                <p className="mt-2 text-base leading-relaxed text-muted-foreground">
                  Regular price: 899 dollars per license per month after the first year. You save
                  5,394 dollars on each license in the first year.
                </p>
                <p className="mt-4 text-base leading-relaxed text-muted-foreground">
                  One license covers one person on your team. Start with one license. Add more as
                  your company grows.
                </p>
                <div className="mt-8">
                  <FeatureList
                    items={[
                      "Every tool your company needs, in one place.",
                      "Design Studio for projects in 2D and 3D.",
                      "Quotes, invoices, and contracts built automatically.",
                      "Unlimited websites and pages for your company.",
                      "Socialite plans and publishes your marketing.",
                      "Dealer prices on pools, spas, saunas, and outdoor kitchens.",
                    ]}
                  />
                </div>
                <div className="mt-auto pt-10">
                  <Button asChild size="lg" className="w-full sm:w-auto">
                    <Link to="/contractor-registration">Register your company</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </section>

        {/* The full package */}
        <section className="mx-auto max-w-[1200px] px-6 pb-16 md:px-12 md:pb-20">
          <Eyebrow>The full package</Eyebrow>
          <h2 className="mt-4 font-serif text-3xl leading-tight tracking-tight md:text-4xl">
            Everything in the full platform license
          </h2>
          <p className="mt-4 max-w-3xl text-base leading-relaxed text-muted-foreground">
            Every license includes all of the tools below.
          </p>

          <div className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
            {PACKAGE_CARDS.map((card) => (
              <Card key={card.name} className="flex flex-col overflow-hidden">
                {card.wordmark ? (
                  <div className="flex items-center bg-[#0f0f10] px-6 py-8">
                    <img
                      src={card.src}
                      alt={card.alt}
                      className="block aspect-[7/1] w-full object-cover object-center"
                      loading="lazy"
                    />
                  </div>
                ) : (
                  <img
                    src={card.src}
                    alt={card.alt}
                    className="block aspect-video w-full object-cover"
                    loading="lazy"
                  />
                )}
                <CardContent className="flex flex-1 flex-col p-6 md:p-8">
                  <h3 className="font-serif text-2xl leading-tight tracking-tight">{card.name}</h3>
                  {card.lines.map((line) => (
                    <p key={line} className="mt-2 text-base leading-relaxed text-muted-foreground">
                      {line}
                    </p>
                  ))}
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* Build your own plan */}
        <section id="build-your-plan" className="mx-auto max-w-[1200px] px-6 pb-16 md:px-12">
          <Eyebrow>Build your own plan</Eyebrow>
          <h2 className="mt-4 font-serif text-3xl leading-tight tracking-tight md:text-4xl">
            Choose what your company needs
          </h2>
          <p className="mt-4 max-w-3xl text-base leading-relaxed text-muted-foreground">
            Your price updates as you choose. There are no surprises.
          </p>
          <div className="mt-10">
            <PlanBuilder />
          </div>
        </section>

        {/* Closing */}
        <section className="mx-auto max-w-[1200px] px-6 pb-24 md:px-12">
          <h2 className="font-serif text-3xl leading-tight tracking-tight md:text-4xl">
            Ready when you are
          </h2>
          <p className="mt-4 max-w-3xl text-base leading-relaxed text-muted-foreground md:text-lg">
            Not sure which plan fits? Start with bidding. You can add the full platform license at
            any time. We are happy to help you choose, and we wish your company well.
          </p>
          <div className="mt-8">
            <Button asChild size="lg">
              <Link to="/contractor-registration">Register your company</Link>
            </Button>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
};

export default Memberships;
