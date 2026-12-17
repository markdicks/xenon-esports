import type { Metadata } from "next";
import "./globals.css";
import "../components/news/news.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://xenonesports.online"),
  title: "Xenon Esports | Play, create and belong",
  description:
    "Xenon Esports brings together competitive players, creators and a gaming community. Find a way to get involved today as we prepare for our January 2027 return.",
  icons: {
    icon: "/favicon.svg",
  },
  openGraph: {
    title: "Xenon Esports | Play, create and belong",
    description:
      "An esports organisation for competitive players, creators and anyone who loves games. Get involved with Xenon today.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="font-sans">{children}</body>
    </html>
  );
}
