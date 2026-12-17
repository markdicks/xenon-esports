import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { PageIntro } from "@/components/layout/PageIntro";
import Link from "next/link";
import { InterestForm } from "./InterestForm";
import { interestAreas } from "@/data/interest-areas";
import { visibleOpportunities } from "@/lib/recruitment-opportunities";

type InterestPageProps = {
  searchParams: Promise<{ areas?: string | string[]; opportunity?: string }>;
};

export default async function InterestPage({ searchParams }: InterestPageProps) {
  const params = await searchParams;
  const opportunity = params.opportunity ? visibleOpportunities().find(({ id }) => id === params.opportunity) : undefined;
  const requested = Array.isArray(params.areas) ? params.areas : params.areas ? [params.areas] : [];
  const initialInterests = requested.filter((value): value is typeof interestAreas[number] =>
    interestAreas.includes(value as typeof interestAreas[number]),
  );

  return (
    <main className="xenon-shell min-h-screen">
      <Navbar />
      <PageIntro backdrop="APPLY" title="Tell us what interests you" description="Pick the areas you’d like to get involved in and tell us how to reach you on Discord." />
      <section className="px-5 pb-14 pt-6 sm:px-8 sm:pb-20">
        <div className="mx-auto max-w-3xl">
          {opportunity ? <aside className="mt-6 border-l-2 border-ion/60 pl-4">
            <p className="font-bold text-white">{opportunity.title}</p>
            <p className="mt-1 text-sm leading-6 text-steel">{opportunity.formHint}</p>
          </aside> : null}
          <InterestForm initialInterests={initialInterests} />
          <p className="mt-6 text-sm text-steel">Looking for the volunteer staff application? <Link href="/join/staff" className="font-bold text-ion underline-offset-4 hover:underline">Continue to the detailed form</Link>.</p>
        </div>
      </section>
      <Footer />
    </main>
  );
}
