import type { Metadata } from "next";
import type { ReactNode } from "react";
import "../ui/trialbridge.css";

export const metadata: Metadata = {
  title: "TrialBridge",
  description: "Explore clinical trial sites with a synthetic sample profile.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
