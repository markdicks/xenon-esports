import { StaffApplicationForm } from "./StaffApplicationForm";
import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { PageIntro } from "@/components/layout/PageIntro";

export default async function StaffApplicationPage() {
  return (
    <main className="xenon-shell min-h-screen">
      <Navbar />
      <PageIntro backdrop="APPLY" title="Staff application" description="Apply to volunteer with Xenon across content, community, operations or events." />
      <section className="px-5 py-12 sm:px-8 sm:py-16">
        <div className="mx-auto max-w-5xl">
          <StaffApplicationForm />
        </div>
      </section>
      <Footer />
    </main>
  );
}
