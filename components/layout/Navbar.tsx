import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { DISCORD_INVITE_URL } from "@/lib/public-links";

const links = [
  { href: "/about", label: "About" },
  { href: "/competitive", label: "Competitive" },
  { href: "/creators", label: "Creators" },
  { href: "/community", label: "Community" },
  { href: "/events", label: "Events" },
  { href: "/updates", label: "Updates" },
  { href: "/collaborations", label: "Collaborations" },
  { href: "/socials", label: "Socials" },
];

export function Navbar() {
  return (
    <header className="sticky top-0 z-50 border-b border-white/10 bg-carbon/78 backdrop-blur-xl">
      <nav aria-label="Main navigation" className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4 sm:px-8">
        <Link
          href="/"
          className="group flex items-center gap-3"
          aria-label="Xenon Esports home"
        >
          <span className="relative h-11 w-11 shrink-0 overflow-visible transition duration-300 group-hover:scale-105">
            <Image
              src="/favicon.svg"
              alt=""
              fill
              sizes="44px"
              className="object-contain opacity-95"
              priority
            />
          </span>
          <span className="hidden font-display text-lg font-black uppercase tracking-[0.22em] text-white sm:block">
            Xenon
          </span>
        </Link>
        <div className="hidden items-center gap-4 xl:flex">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="inline-flex min-h-11 items-center text-sm font-semibold text-steel transition hover:text-white"
            >
              {link.label}
            </Link>
          ))}
        </div>
        <div className="ml-auto hidden shrink-0 items-center gap-2 sm:flex xl:ml-0">
          <Button href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer" variant="secondary" className="min-h-10 px-2.5 text-[10px] sm:px-4 sm:text-xs">
            Join Discord
          </Button>
          <Button href="/join" className="min-h-10 px-2.5 text-[10px] sm:px-4 sm:text-xs">
            Get involved
          </Button>
        </div>
        <details className="group relative ml-3 xl:hidden">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md px-3 text-sm font-bold text-white hover:text-ion [&::-webkit-details-marker]:hidden">
            Menu <span aria-hidden="true" className="transition-transform group-open:rotate-180">▾</span>
          </summary>
          <ul className="absolute right-0 top-full z-10 mt-2 max-h-[65vh] w-52 overflow-y-auto rounded-lg border border-white/15 bg-carbon p-2 shadow-xl">
            {links.map((link) => (
              <li key={link.href}><Link href={link.href} className="flex min-h-11 items-center rounded-md px-3 text-sm font-semibold text-steel hover:bg-white/10 hover:text-white">{link.label}</Link></li>
            ))}
          </ul>
        </details>
      </nav>
      <div className="grid grid-cols-2 gap-2 border-t border-white/10 px-5 py-2 sm:hidden">
        <Button href="/join" className="w-full !min-h-11 !px-2 !text-xs !tracking-normal whitespace-nowrap">Get involved</Button>
        <Button href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer" variant="secondary" className="w-full !min-h-11 !px-2 !text-xs !tracking-normal whitespace-nowrap">Join Discord</Button>
      </div>
    </header>
  );
}
