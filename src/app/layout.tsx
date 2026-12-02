import type { Metadata } from "next";
import { Bricolage_Grotesque } from "next/font/google";
import "./globals.css";

const bricolage = Bricolage_Grotesque({ variable: "--font-bricolage", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Hilltop",
  description: "Planering, tid och fakturering – Jira och Severa på ett ställe.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="sv" className={`${bricolage.variable} h-full antialiased`}>
      <body className="h-full text-[13px]">{children}</body>
    </html>
  );
}
