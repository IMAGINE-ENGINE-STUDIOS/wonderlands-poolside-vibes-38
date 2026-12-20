import * as React from "react";
import { Helmet } from "react-helmet";
import { Link } from "react-router-dom";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";

/**
 * Memberships — /memberships
 * The two ways a company works with Wonderlands World, in public, with
 * prices: the procurement bidding membership on its own, and the full
 * platform license per person. Copy follows the founder's standing rules:
 * plain warm sentences, short lines, a few clear steps per offer, one
 * obvious action per section, and no dash characters anywhere in the copy.
 * No product prices appear here; the two membership prices are the subject.
 * No photography is used: the repo's pool imagery is renders, and the page
 * follows the rule of designing without a photo rather than substituting.
 */

const Eyebrow = ({ children }: { children: React.ReactNode }) => (
  <p className="text-[10px] uppercase tracking-[0.42em] text-muted-foreground">{children}</p>
);

const Steps = ({ steps }: { steps: string[] }) => (
  <ol className="space-y-4">
    {steps.map((step, i) => (
      <li key={step} className="flex items-start gap-4">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary font-serif text-sm text-primary-foreground">
          {i + 1}
        </span>
        <span className="pt-1 text-base leading-relaxed">{step}</span>
      </li>
    ))}
  </ol>
);

const INCLUDES: { name: string; line: string }[] = [
  {
    name: "Design Studio",
    line: "Design projects in 2D and 3D.",
  },
  {
    name: "Product configuration",
    line: "Configure every product with your customer, piece by piece, exactly as it will be built.",
  },
  {
    name: "Live video tool",
    line: "Meet clients face to face and present designs on the call.",
  },
  {
    name: "CRM",
    line: "Every client, payment, and job in one place.",
  },
  {
    name: "Automatic documents",
    line: "Quotes, invoices, and contracts built automatically.",
  },
  {
    name: "Website builder",
    line: "Build unlimited websites and pages with any of our technologies.",
  },
  {
    name: "Socialite",
    line: "The marketing and content suite. It plans and publishes your content.",
  },
  {
    name: "Procurement and dealer status",
    line: "Access the procurement platform. Buy our pools, spas, saunas, and outdoor kitchens at dealer prices. Wonderlands distributes them to you, ready to sell and install.",
  },
];

const Memberships = () => {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <Helmet>
        <title>Memberships · Wonderlands World</title>
        <meta
          name="description"
          content="Two simple ways to work with Wonderlands World. Bid on projects for 150 dollars a month, or license the full platform for your team."
        />
      </Helmet>

      <Header />

      <main>
        {/* Header */}
        <section className="mx-auto max-w-[1200px] px-6 pb-10 pt-20 md:px-12 md:pt-28">
          <Eyebrow>Wonderlands World</Eyebrow>
          <h1 className="mt-6 font-serif text-4xl leading-tight tracking-tight md:text-6xl">
            Memberships
          </h1>
          <p className="mt-8 max-w-3xl text-base leading-relaxed text-muted-foreground md:text-lg">
            Welcome. There are two simple ways to work with Wonderlands. Choose the one that fits
            your company today. You can start small and add more when you are ready.
          </p>
        </section>

        {/* Section 1: procurement bidding membership */}
        <section className="mx-auto max-w-[1200px] px-6 pb-16 md:px-12">
          <Card>
            <CardContent className="p-8 md:p-12">
              <Eyebrow>For contractors and trades</Eyebrow>
              <h2 className="mt-4 font-serif text-3xl leading-tight tracking-tight md:text-4xl">
                Procurement Bidding Membership
              </h2>
              <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground">
                Post your projects. Bid on ours. One simple membership covers both.
              </p>

              <div className="mt-8 grid gap-10 md:grid-cols-2">
                <div>
                  <p className="text-sm font-medium uppercase tracking-[0.2em] text-muted-foreground">
                    What you can do
                  </p>
                  <ul className="mt-4 list-disc space-y-3 pl-5 text-base leading-relaxed">
                    <li>Post your own projects and receive quotes from other trades.</li>
                    <li>Bid on every project Wonderlands publishes. Bidding is unlimited.</li>
                  </ul>

                  <div className="mt-10">
                    <p className="text-sm font-medium uppercase tracking-[0.2em] text-muted-foreground">
                      Start in three simple steps
                    </p>
                    <div className="mt-4">
                      <Steps
                        steps={[
                          "Create your business account.",
                          "Open the procurement platform.",
                          "Post your first project or place your first bid.",
                        ]}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-col">
                  <div className="bg-muted/40 p-6">
                    <p className="text-[10px] uppercase tracking-[0.3em] text-muted-foreground">
                      Price
                    </p>
                    <p className="mt-3 font-serif text-4xl leading-snug">
                      150 dollars{" "}
                      <span className="block text-xl text-muted-foreground sm:inline">
                        a month
                      </span>
                    </p>
                    <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                      It stands alone. There is no setup fee. No other subscription is required.
                    </p>
                  </div>
                  <div className="mt-8">
                    <Button asChild size="lg" className="w-full sm:w-auto">
                      <Link to="/procurement">Open the procurement platform</Link>
                    </Button>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* Section 2: the full platform license */}
        <section className="mx-auto max-w-[1200px] px-6 pb-16 md:px-12">
          <Card>
            <CardContent className="p-8 md:p-12">
              <Eyebrow>For growing companies</Eyebrow>
              <h2 className="mt-4 font-serif text-3xl leading-tight tracking-tight md:text-4xl">
                The Full Platform License
              </h2>
              <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground">
                One license gives one person on your team the entire platform. Start with one
                license. Add more as your company grows.
              </p>

              <div className="mt-10">
                <p className="text-sm font-medium uppercase tracking-[0.2em] text-muted-foreground">
                  Everything in your license
                </p>
                <div className="mt-5 grid gap-x-10 gap-y-6 sm:grid-cols-2">
                  {INCLUDES.map((item) => (
                    <div key={item.name}>
                      <p className="font-medium">{item.name}</p>
                      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                        {item.line}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <Separator className="my-10" />

              <div className="grid gap-10 md:grid-cols-2">
                <div>
                  <p className="text-sm font-medium uppercase tracking-[0.2em] text-muted-foreground">
                    Start in three simple steps
                  </p>
                  <div className="mt-4">
                    <Steps
                      steps={[
                        "Register your company.",
                        "Add your first license.",
                        "Start working in your account.",
                      ]}
                    />
                  </div>
                  <div className="mt-8">
                    <Button asChild size="lg" className="w-full sm:w-auto">
                      <Link to="/contractor-registration">Register your company</Link>
                    </Button>
                  </div>
                </div>

                <div className="flex flex-col gap-6">
                  <div className="bg-muted/40 p-6">
                    <p className="text-[10px] uppercase tracking-[0.3em] text-muted-foreground">
                      Price
                    </p>
                    <p className="mt-3 font-serif text-4xl leading-snug">
                      899 dollars{" "}
                      <span className="block text-xl text-muted-foreground sm:inline">
                        per license per month
                      </span>
                    </p>
                  </div>
                  <div className="bg-muted/40 p-6">
                    <p className="text-[10px] uppercase tracking-[0.3em] text-muted-foreground">
                      Christmas offer
                    </p>
                    <p className="mt-3 text-base leading-relaxed">
                      Registered companies receive 50 percent off the entire first year.
                    </p>
                    <p className="mt-2 text-base leading-relaxed">
                      You pay 449.50 dollars per license per month for twelve months.
                    </p>
                    <p className="mt-2 text-base leading-relaxed">
                      You save 5,394 dollars per license over the year.
                    </p>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* Closing */}
        <section className="mx-auto max-w-[1200px] px-6 pb-24 md:px-12">
          <p className="max-w-3xl text-base leading-relaxed text-muted-foreground md:text-lg">
            Not sure which one fits? Start with bidding. You can add the full platform license at
            any time. We are happy to help you choose.
          </p>
        </section>
      </main>

      <Footer />
    </div>
  );
};

export default Memberships;
