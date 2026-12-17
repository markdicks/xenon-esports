import Image from "next/image";
import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-svh flex-col bg-[#060611] text-white [background-image:radial-gradient(ellipse_at_75%_50%,#191331_0%,transparent_63%)]">
      <header className="mx-auto w-full max-w-6xl px-5 pt-5 sm:px-8 sm:pt-7">
        <Link href="/" prefetch={false} aria-label="Xenon Esports home"
          className="inline-flex min-h-11 items-center gap-3 rounded-sm font-display text-sm font-bold uppercase tracking-[0.18em]">
          <Image src="/favicon.svg" alt="" width={34} height={34} className="brightness-0 invert" unoptimized />
          <span>Xenon Esports</span>
        </Link>
      </header>

      <section aria-labelledby="not-found-heading" className="mx-auto grid w-full max-w-6xl flex-1 content-center gap-8 px-5 pb-10 pt-10 sm:px-8 sm:pb-14 sm:pt-12 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:items-center lg:gap-12">
        <div>
          <p className="mb-3 font-display text-sm font-bold tracking-[0.24em] text-volt">404</p>
          <h1 id="not-found-heading" className="font-display text-[clamp(2.15rem,6vw,4.5rem)] font-black leading-[1.04] tracking-tight">
            Page not found.
          </h1>
          <p className="mt-4 max-w-[30ch] leading-7 text-steel">The page you were looking for may have moved.</p>
          <Link href="/" prefetch={false} className="mt-6 inline-flex min-h-12 items-center gap-2 rounded-md bg-volt px-5 py-3 text-sm font-bold text-carbon transition-colors hover:bg-ion sm:mt-8">
            <span aria-hidden="true">←</span> Back to home
          </Link>
        </div>

        <Image
          src="/branding/not-found-wolves.webp"
          alt="Two silver wolves searching a moonlit hillside."
          width={960}
          height={720}
          loading="eager"
          unoptimized
          className="h-auto w-full rounded-xl border border-[#b6a4ff]/20 bg-[#090616]"
        />
      </section>
    </main>
  );
}
