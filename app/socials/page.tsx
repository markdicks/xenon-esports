import type { Metadata } from "next";
import { getPublicSocials } from "@/lib/socials-page";
import { SocialsContent } from "@/components/socials/SocialsContent";
export const dynamic = "force-dynamic";

const title = "Xenon Esports Socials";
const description = "Find Xenon Esports on Discord, Instagram, YouTube, TikTok and more. Explore our official social channels and community links.";
const shareImage = { url: "/socials/share.png", width: 1200, height: 630, alt: "Xenon Esports Socials" };

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/socials" },
  openGraph: { title, description, url: "/socials", siteName: "Xenon Esports", type: "website", images: [{ ...shareImage, type: "image/png" }] },
  twitter: { card: "summary_large_image", title, description, images: [shareImage] },
};

export default async function SocialsPage() { const data = await getPublicSocials(); return <SocialsContent page={data.page} destinations={data.destinations} />; }
