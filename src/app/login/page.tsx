import { Suspense } from "react";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { CloudDecoration } from "@/components/CloudDecoration";
import { DemoLoginNotice, LoginForm } from "./LoginForm";
import { DesktopDownload } from "./DesktopDownload";
import { DesktopUpdate } from "@/components/DesktopUpdate";

export const metadata = { title: "Logga in · Hilltop" };

export default function LoginPage() {
  return (
    <div className="relative grid h-full place-items-center overflow-hidden bg-login-bg p-6">
      <CloudDecoration className="pointer-events-none absolute bottom-0 right-[-8%] z-0 w-[120vw] text-login-wave" />
      {/* Grain ovanpå bakgrund och våg */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1] bg-[url(/grain-v2.jpg)] opacity-50 mix-blend-overlay"
      />
      <div className="relative z-10 w-full max-w-[400px]">
        <h1 className="mb-8 text-center font-display text-5xl font-bold tracking-tight text-login-title">Hilltop</h1>
        <div className="rounded-2xl bg-surface p-8 shadow-float sm:p-10">
          {isSupabaseConfigured ? (
            <Suspense>
              <LoginForm />
            </Suspense>
          ) : (
            <DemoLoginNotice />
          )}
        </div>
        <DesktopDownload />
        <DesktopUpdate />
      </div>
    </div>
  );
}
