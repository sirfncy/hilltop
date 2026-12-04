import Link from "next/link";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { CloudDecoration } from "@/components/CloudDecoration";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Logga in · Hilltop" };

export default function LoginPage() {
  return (
    <div className="relative grid h-full place-items-center overflow-hidden p-6" style={{ background: "radial-gradient(circle at 50% 40%, #C1DCE1, #AFCBCF)" }}>
      <CloudDecoration className="pointer-events-none absolute bottom-0 right-[-8%] z-0 w-[120vw] text-[#b4cdd2]" />
      <div className="relative z-10 w-full max-w-sm">
        <h1 className="mb-10 text-center font-display text-5xl font-bold tracking-tight text-white">Hilltop</h1>
        <div className="rounded-xl border border-white/20 bg-surface/90 p-10 backdrop-blur-sm">
          {isSupabaseConfigured ? (
            <LoginForm />
          ) : (
            <p className="text-muted">
              Supabase är inte kopplat än – appen körs i demoläge. <Link href="/veckoplan" className="text-primary underline">Gå till appen</Link>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
