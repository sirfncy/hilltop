"use client";

import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "@/lib/hooks/useFocusTrap";
import Link from "next/link";
import { ArrowUp, Loader2, Sparkles, X } from "lucide-react";
import { askHilltop } from "@/lib/actions/askHilltop";
import { useT } from "./LocaleProvider";

type Turn = { q: string; a: string };

/** Claudes svar: rader, punktlistor och länkar inom appen ([text](/sökväg)). Inget annat tolkas som kod eller HTML. */
function Answer({ text, onNavigate }: { text: string; onNavigate: () => void }) {
  const inline = (line: string) =>
    line.split(/(\[[^\]]+\]\(\/[^)\s]*\))/g).map((part, i) => {
      const m = part.match(/^\[([^\]]+)\]\((\/[^)\s]*)\)$/);
      if (!m || m[2].startsWith("//")) return <Fragment key={i}>{part.replace(/\*\*/g, "")}</Fragment>;
      return (
        <Link key={i} href={m[2]} onClick={onNavigate} className="text-primary underline-offset-2 hover:underline">
          {m[1]}
        </Link>
      );
    });
  const blocks: React.ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (!list.length) return;
    blocks.push(
      <ul key={`ul-${blocks.length}`} className="space-y-1 pl-4">
        {list.map((l, i) => (
          <li key={i} className="list-disc marker:text-muted">
            {inline(l)}
          </li>
        ))}
      </ul>,
    );
    list = [];
  };
  for (const line of text.split("\n")) {
    const item = line.match(/^\s*[-•*]\s+(.*)$/);
    if (item) list.push(item[1]);
    else {
      flush();
      if (line.trim()) blocks.push(<p key={`p-${blocks.length}`}>{inline(line)}</p>);
    }
  }
  flush();
  return <div className="space-y-2 text-sm leading-relaxed text-ink">{blocks}</div>;
}

/** Förslag som visas innan man frågat något. Ett klick ställer frågan. */
const SUGGESTIONS = [
  "Vad är försenat den här veckan?",
  "Vad ska jag jobba med idag?",
  "Hur mycket tid har jag registrerat den här veckan?",
  "Vem är ledig nästa vecka?",
];

/**
 * Fråga Hilltop: en ruta som ser ut som sökrutan, där man frågar fritt om ärenden, projekt, tid och frånvaro.
 * Svaren bygger bara på det man själv får se. Samtalet finns kvar om man stänger och öppnar rutan igen.
 */
export function AskHilltopPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const tr = useT();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const input = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, undefined, "first", open);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [turns, asking]);

  function ask(text?: string) {
    const q = (text ?? question).trim();
    if (!q || asking) return;
    setQuestion("");
    setError(null);
    setAsking(q);
    startTransition(async () => {
      const res = await askHilltop(q, turns).catch(() => ({ error: "Claude kunde inte svara just nu. Försök igen.", answer: undefined }));
      setAsking(null);
      if (res.answer) setTurns((t) => [...t, { q, a: res.answer! }]);
      else {
        setError(tr(res.error ?? "Claude kunde inte svara just nu. Försök igen."));
        setQuestion(q);
      }
      input.current?.focus();
    });
  }

  if (!open) return null;
  const busy = Boolean(asking);
  return createPortal(
    <>
      <div className="fade-in fixed inset-0 z-[60] scrim-dim" onClick={onClose} aria-hidden />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={tr("Fråga Hilltop")}
        className="dialog fixed left-1/2 top-1/2 z-[70] flex max-h-[min(44rem,calc(100dvh-4rem))] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask();
          }}
          className="flex items-center gap-4 border-b border-line px-8 transition-shadow focus-within:shadow-[inset_0_-2px_0_var(--color-primary)]"
        >
          <Sparkles size={22} className="shrink-0 text-primary" aria-hidden />
          <textarea
            ref={input}
            rows={1}
            value={question}
            maxLength={1000}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                ask();
              }
            }}
            placeholder={tr("Fråga Hilltop, t.ex. vad är försenat den här veckan?")}
            aria-label={tr("Fråga")}
            className="max-h-40 min-w-0 flex-1 resize-none bg-transparent py-5 text-lg outline-none [field-sizing:content] focus-visible:shadow-none! focus-visible:outline-none! placeholder:text-muted"
          />
          {busy ? (
            <span className="flex shrink-0 items-center gap-2 text-sm text-muted">
              <Loader2 size={14} className="animate-spin" aria-hidden />
              {tr("Claude letar…")}
            </span>
          ) : (
            question.trim() && (
              <button
                type="submit"
                aria-label={tr("Fråga")}
                className="grid size-8 shrink-0 place-items-center rounded-md bg-primary text-on-primary hover:bg-primary-hover"
              >
                <ArrowUp size={16} />
              </button>
            )
          )}
          <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={20} />
          </button>
        </form>

        {error && (
          <p role="alert" className="px-8 pt-4 text-sm text-alert">
            {error}
          </p>
        )}

        {turns.length === 0 && !asking && (
          // Innan första frågan: några förslag att klicka på, så att rutan inte bara är ett tomt fält
          <div className="px-8 pb-6 pt-5">
            <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted">{tr("Prova att fråga")}</p>
            <ul className="-mx-3 mt-2">
              {SUGGESTIONS.map((q) => (
                <li key={q}>
                  <button type="button" onClick={() => ask(tr(q))} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-ink-2 hover:bg-subtle hover:text-ink">
                    <Sparkles size={15} className="shrink-0 text-muted" aria-hidden />
                    {tr(q)}
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-muted">{tr("Svaren bygger bara på det du själv får se i Hilltop.")}</p>
          </div>
        )}

        {(turns.length > 0 || asking) && (
          <div ref={scroller} className="min-h-0 flex-1 space-y-6 overflow-y-auto px-8 py-5" aria-live="polite">
            {turns.map((t, i) => (
              <div key={i} className="space-y-2">
                <p className="text-sm font-medium text-ink-2">{t.q}</p>
                <Answer text={t.a} onNavigate={onClose} />
              </div>
            ))}
            {asking && <p className="text-sm font-medium text-ink-2">{asking}</p>}
          </div>
        )}
      </div>
    </>,
    document.body,
  );
}
