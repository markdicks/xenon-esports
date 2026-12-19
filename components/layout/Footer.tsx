import Link from "next/link";

export function Footer() {
  return (
    <footer className="border-t border-white/10 px-5 py-8 sm:px-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 text-sm text-steel sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-display font-bold uppercase tracking-[0.24em] text-white">Xenon Esports</p>
          <p className="mt-2">Competitive players, creators and a community built around games.</p>
        </div>
        <nav aria-label="More Xenon pages" className="flex flex-wrap gap-x-5 gap-y-2">
          <Link className="transition hover:text-white" href="/teams">Teams</Link>
          <a className="transition hover:text-white" href="/leadership">Leadership</a>
          <a className="transition hover:text-white" href="/roadmap">Roadmap</a>
          <Link className="transition hover:text-white" href="/collaborations">Collaborations</Link>
          <a className="transition hover:text-white" href="/contact">Contact</a>
          <Link className="transition hover:text-white" href="/socials">Socials</Link>
        </nav>
      </div>
    </footer>
  );
}
