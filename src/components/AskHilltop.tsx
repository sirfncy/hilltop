"use client";

import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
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

/**
 * Fråga Hilltop: en ruta ovanför verktygsraden där man frågar fritt om ärenden, projekt, tid och frånvaro.
 * Svaren bygger bara på det man själv får se. Rutan ligger kvar när man följer en länk, så att man kan fråga vidare.
 */
export function AskHilltopPanel({ open, onClose, besideNotes = false }: { open: boolean; onClose: () => void; besideNotes?: boolean }) {
  const tr = useT();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const input = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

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

  function ask() {
    const q = question.trim();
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
  return createPortal(
    <div
      role="dialog"
      aria-label={tr("Fråga Hilltop")}
      className={`dialog fixed bottom-24 right-4 z-[60] flex max-h-[min(36rem,calc(100dvh-8rem))] w-[calc(100%-2rem)] max-w-md flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl sm:right-5 ${besideNotes ? "lg:right-[calc(400px+1.25rem)]" : ""}`}
    >
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <Sparkles size={15} className="text-primary" aria-hidden />
          {tr("Fråga Hilltop")}
        </h2>
        <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
          <X size={16} />
        </button>
      </div>

      {(turns.length > 0 || asking) && (
        <div ref={scroller} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4" aria-live="polite">
          {turns.map((t, i) => (
            <div key={i} className="space-y-2">
              <p className="ml-auto w-fit max-w-[85%] rounded-lg bg-subtle px-3 py-2 text-sm text-ink-2">{t.q}</p>
              <Answer text={t.a} onNavigate={() => undefined} />
            </div>
          ))}
          {asking && (
            <div className="space-y-2">
              <p className="ml-auto w-fit max-w-[85%] rounded-lg bg-subtle px-3 py-2 text-sm text-ink-2">{asking}</p>
              <p className="flex items-center gap-2 text-sm text-muted">
                <Loader2 size={14} className="animate-spin" aria-hidden />
                {tr("Claude letar…")}
              </p>
            </div>
          )}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask();
        }}
        className={`flex items-end gap-2 px-3 py-3 ${turns.length || asking ? "border-t border-line" : ""}`}
      >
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
          placeholder={tr("Vad är försenat den här veckan?")}
          aria-label={tr("Fråga")}
          className="max-h-32 min-h-10 flex-1 resize-none rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none [field-sizing:content] focus:border-primary"
        />
        <button
          type="submit"
          disabled={!question.trim() || Boolean(asking)}
          aria-label={tr("Fråga")}
          className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
        >
          <ArrowUp size={18} />
        </button>
      </form>
      {error && (
        <p role="alert" className="px-4 pb-3 text-xs text-alert">
          {error}
        </p>
      )}
    </div>,
    document.body,
  );
}
