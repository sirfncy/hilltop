import type { Metadata } from "next";
import { Bricolage_Grotesque } from "next/font/google";
import "./globals.css";
import { themeBootScript } from "@/lib/theme";
import { StaleVersionGuard } from "@/components/StaleVersionGuard";

const bricolage = Bricolage_Grotesque({ variable: "--font-bricolage", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Hilltop",
  description: "Planering, tid och fakturering – Jira och Severa på ett ställe.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="sv"
      data-accent="blue"
      data-version={process.env.VERCEL_DEPLOYMENT_ID} // läses av staleVersion.ts
      className={`${bricolage.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body className="h-full text-[14px] xl:text-[15px]">
        {children}
        <StaleVersionGuard />
      </body>
    </html>
  );
}
