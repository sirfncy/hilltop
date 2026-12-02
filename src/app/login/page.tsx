import Link from "next/link";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Logga in · Workhub" };

export default function LoginPage() {
  return (
    <div className="grid h-full place-items-center p-6">
      <div className="w-full max-w-sm rounded-xl border border-line bg-surface p-10">
        <h1 className="font-display text-2xl font-bold tracking-tight">Workhub</h1>
        <p className="mb-8 mt-1 text-muted">Logga in för att fortsätta.</p>
        {isSupabaseConfigured ? (
          <LoginForm />
        ) : (
          <p className="text-muted">
            Supabase är inte kopplat än – appen körs i demoläge. <Link href="/veckoplan" className="text-primary underline">Gå till appen</Link>
          </p>
        )}
      </div>
    </div>
  );
}
