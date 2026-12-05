import Link from "next/link";
import { Suspense } from "react";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { CloudDecoration } from "@/components/CloudDecoration";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Logga in · Hilltop" };

export default function LoginPage() {
  return (
    <div className="relative grid h-full place-items-center overflow-hidden bg-login-bg p-6">
      <CloudDecoration className="pointer-events-none absolute bottom-0 right-[-8%] z-0 w-[120vw] text-login-wave" />
      {/* Grain ovanpå bakgrund och våg */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1] bg-[url(/grain.png)] opacity-50 mix-blend-overlay"
      />
      <div className="relative z-10 w-full max-w-[400px]">
        <h1 className="mb-8 text-center font-display text-5xl font-bold tracking-tight text-white">Hilltop</h1>
        <div className="rounded-2xl bg-surface p-8 shadow-[0_24px_60px_-24px_rgb(0_0_0/0.18)] sm:p-10">
          {isSupabaseConfigured ? (
            <Suspense>
              <LoginForm />
            </Suspense>
          ) : (
            <p className="text-muted">
              Supabase är inte kopplat än – appen körs i demoläge.{" "}
              <Link href="/veckoplan" className="text-primary underline">Gå till appen</Link>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
