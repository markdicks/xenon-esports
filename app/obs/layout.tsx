import type { Metadata } from "next";
import "./stream.css";
import "./scene-pack.css";
import "./lineup.css";

export const metadata: Metadata = {
  robots: { index: false, follow: false, noarchive: true },
  referrer: "no-referrer",
};

export default function ObsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
