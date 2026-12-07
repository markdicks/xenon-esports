import { ContactForm } from "./ContactForm";
import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { contactCategories } from "@/data/contact-categories";

export default async function ContactPage({ searchParams }: { searchParams: Promise<{ category?: string | string[] }> }) {
  const { category } = await searchParams;
  const initialCategory = typeof category === "string" ? contactCategories.find((name) => name.toLowerCase() === category.toLowerCase()) : undefined;
  return (
    <main className="xenon-shell min-h-screen">
      <Navbar />
      <section className="px-5 py-20 sm:px-8 sm:py-28">
        <div className="mx-auto max-w-4xl">
          <div className="mb-10 text-center">
            <p className="font-display text-xs font-bold uppercase tracking-[0.34em] text-ion">
              Contact
            </p>
            <h1 className="mt-3 font-display text-4xl font-black leading-tight text-white sm:text-6xl">
              Get in touch with Xenon.
            </h1>
            <p className="mx-auto mt-4 max-w-2xl text-base leading-7 text-steel sm:text-lg">
              Tell us what you have in mind for a partnership, business or media enquiry. If you just have a question, you’re welcome here too.
            </p>
          </div>

          <p className="mb-6 text-center text-sm text-steel"><a className="font-bold text-ion underline-offset-4 hover:underline" href="/join">Get involved with Xenon</a></p>
          <ContactForm initialCategory={initialCategory} />
        </div>
      </section>
      <Footer />
    </main>
  );
}
