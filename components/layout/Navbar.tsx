"use client";

import { useEffect, useRef, type KeyboardEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { DISCORD_INVITE_URL } from "@/lib/public-links";

const primaryLinks = [
  { href: "/about", label: "About" },
  { href: "/teams", label: "Teams" },
  { href: "/events", label: "Events" },
  { href: "/updates", label: "News" },
  { href: "/contact", label: "Contact" },
];

const moreLinks = [
  { href: "/competitive", label: "Competitive" },
  { href: "/community", label: "Community" },
  { href: "/creators", label: "Creators" },
  { href: "/collaborations", label: "Collaborations" },
  { href: "/leadership", label: "Leadership" },
  { href: "/socials", label: "Socials" },
];

const desktopLink = "inline-flex min-h-11 items-center border-b-2 border-transparent px-1 text-sm font-semibold text-steel hover:text-white data-[active=true]:border-volt data-[active=true]:text-white";
const menuLink = "flex min-h-11 touch-manipulation items-center rounded-md px-3 text-sm font-semibold text-steel [@media(hover:hover)]:hover:bg-white/10 [@media(hover:hover)]:hover:text-white data-[active=true]:bg-white/10 data-[active=true]:text-volt";

function dismissMenu(event: KeyboardEvent<HTMLDetailsElement>) {
  if (event.key !== "Escape" || !event.currentTarget.open) return;
  event.preventDefault();
  event.currentTarget.open = false;
  event.currentTarget.querySelector("summary")?.focus();
}

function NavMenu({ mobile = false }: { mobile?: boolean }) {
  const pathname = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);
  const links = mobile ? [...primaryLinks, ...moreLinks] : moreLinks;
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  useEffect(() => {
    const details = menu.current;
    if (!details) return;

    function dismissOnOutsideTap(event: PointerEvent) {
      if (details?.open && event.target instanceof Node && !details.contains(event.target)) {
        details.open = false;
      }
    }

    document.addEventListener("pointerdown", dismissOnOutsideTap, true);
    return () => document.removeEventListener("pointerdown", dismissOnOutsideTap, true);
  }, []);

  return (
    <details
      ref={menu}
      className={`group relative ${mobile ? "lg:hidden" : "hidden lg:block"}`}
      onKeyDown={dismissMenu}
      onBlur={(event) => {
        // Safari can blur the summary without focusing the tapped link before its click.
        const next = event.relatedTarget;
        if (next && next !== document.body && !event.currentTarget.contains(next)) event.currentTarget.open = false;
      }}
    >
      <summary
        data-active={!mobile && moreLinks.some(({ href }) => isActive(href))}
        className={`${desktopLink} cursor-pointer list-none gap-1.5 [&::-webkit-details-marker]:hidden`}
      >
        {mobile ? "Menu" : "More"}
        <span aria-hidden="true" className="text-xs transition-transform group-open:rotate-180">▾</span>
      </summary>
      <ul className="absolute right-0 top-full z-10 mt-2 max-h-[75dvh] w-52 overflow-y-auto rounded-lg border border-white/15 bg-carbon p-2 shadow-xl">
        {links.map(({ href, label }) => (
          <li key={href}>
            <Link href={href} className={menuLink} data-active={isActive(href)}
              aria-current={pathname === href ? "page" : undefined}
              onNavigate={() => {
                if (menu.current) menu.current.open = false;
              }}>{label}</Link>
          </li>
        ))}
        <li className="mt-1 border-t border-white/10 pt-1">
          <a href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer" className={menuLink}>Join Discord <span className="ml-1" aria-hidden="true">↗</span></a>
        </li>
      </ul>
    </details>
  );
}

export function Navbar() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-50 border-b border-white/10 bg-carbon/90 backdrop-blur-xl">
      <nav aria-label="Main navigation" className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3 sm:px-8">
        <Link href="/" className="group flex shrink-0 items-center gap-2" aria-label="Xenon Esports home" aria-current={pathname === "/" ? "page" : undefined}>
          <span className="relative h-10 w-10 shrink-0 transition group-hover:scale-105">
            <Image src="/favicon.svg" alt="" fill sizes="40px" className="object-contain opacity-90 brightness-0 invert" priority />
          </span>
          <span className="hidden font-display text-sm font-black uppercase tracking-[0.2em] text-white min-[380px]:block">Xenon</span>
        </Link>
        <div className="hidden items-center gap-5 lg:flex xl:gap-7">
          {primaryLinks.map(({ href, label }) => (
            <Link key={href} href={href} className={desktopLink}
              data-active={pathname === href || pathname.startsWith(`${href}/`)}
              aria-current={pathname === href ? "page" : undefined}>{label}</Link>
          ))}
          <NavMenu />
        </div>
        <div className="flex shrink-0 items-center gap-3 sm:gap-5">
          <Button href="/join" className="!px-3 !py-2.5 !text-xs !tracking-[0.08em] sm:!px-4" aria-current={pathname === "/join" ? "page" : undefined}>Apply</Button>
          <NavMenu mobile />
        </div>
      </nav>
    </header>
  );
}
