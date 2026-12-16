"use client";

import type { ReactNode } from "react";
import { useT } from "./LocaleProvider";
import { PROSPECT_STATUSES, isOpen } from "@/lib/prospects";

/**
 * Skelett som visas medan data läses in. Varje sida har sitt eget skelett med samma rubrik,
 * samma behållare och samma radhöjder som det riktiga innehållet, så att inget hoppar när datan kommer.
 * Använder bara neutrala tokens. Mått som matchar sidorna står i kommentarerna.
 *
 * Text som beror på data (Inställningar, Statistik) visas som staplar. Fasta rubriker och flikar (t.ex. Inbox, Projekt,
 * flikarna på projektsidan) visar den riktiga texten, översatt till valt språk.
 */

/** En grå, pulserande yta. Rundar och färgar själv om inget annat anges. */
export function Skeleton({ className = "" }: { className?: string }) {
  const round = className.includes("rounded") ? "" : "rounded-md";
  const tone = /(^|\s)bg-/.test(className) ? "" : "bg-line/70";
  return <div className={`animate-pulse ${round} ${tone} ${className}`} aria-hidden />;
}

/** Gemensam ram: skärmläsare får veta att något laddas. */
function Status({ children, className = "" }: { children: ReactNode; className?: string }) {
  const tr = useT();
  return (
    <div role="status" aria-label={tr("Laddar")} className={`fade-in ${className}`}>
      {children}
    </div>
  );
}

/**
 * Samma som PageHeader: 41 px utan och 58 px med rubrik över. Med `title` visas den riktiga rubriken
 * (för sidor med fast rubrik), annars en stapel.
 */
function Head({ title, eyebrow = false, actions }: { title?: string; eyebrow?: boolean; actions?: ReactNode }) {
  const tr = useT();
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 pb-8">
      <div>
        {eyebrow && (
          <div className="flex h-[17px] items-center">
            <Skeleton className="h-3 w-28" />
          </div>
        )}
        {title ? (
          <h1 className="mt-1.5 whitespace-nowrap font-display text-[28px] font-medium leading-tight tracking-tight">{tr(title)}</h1>
        ) : (
          <div className="mt-1.5 flex h-[35px] items-center">
            <Skeleton className="h-7 w-44" />
          </div>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** Knapp i sidhuvudet */
const Btn = ({ w, h = "h-8" }: { w: string; h?: string }) => <Skeleton className={`${h} ${w} rounded-md`} />;
/** Liten fyrkantig ikonknapp (veckobläddring m.m.) */
const IconBtn = () => <Skeleton className="size-[30px] rounded-md" />;

/** Rad i en lista med kantlinje: stapel i varje "kolumn". Bredder väljs per rad så det inte ser stämplat ut. */
const WIDTHS = ["w-2/3", "w-1/2", "w-3/4", "w-2/5", "w-3/5", "w-1/3"];
const pick = (i: number, offset = 0) => WIDTHS[(i + offset) % WIDTHS.length];

/** Kortet som listor och tabeller ligger i */
const CARD = "overflow-hidden rounded-xl border border-line bg-surface";

/* ───────────────────────── Allmänt ───────────────────────── */

/** Reserv för rutter utan eget skelett: rubrik och en lista med rader. */
export function ListSkeleton({ rows = 6, header = true }: { rows?: number; header?: boolean }) {
  return (
    <Status>
      {header && <Head />}
      <ul className={`divide-y divide-line ${CARD}`}>
        {Array.from({ length: rows }, (_, i) => (
          <li key={i} className="flex items-center gap-4 px-5 py-4">
            <Skeleton className="h-4 w-16 shrink-0" />
            <Skeleton className={`h-4 ${pick(i)}`} />
          </li>
        ))}
      </ul>
    </Status>
  );
}

/** Sidor som ännu inte är byggda (Support): riktig rubrik och rutan med text. */
export function PlaceholderSkeleton({ title }: { title: string }) {
  return (
    <Status>
      <Head title={title} />
      <div className="max-w-xl rounded-xl border border-line bg-surface p-8">
        <Skeleton className="h-4 w-3/4" />
        <div className="mt-5 space-y-2.5 pl-5">
          <Skeleton className="h-3.5 w-2/3" />
          <Skeleton className="h-3.5 w-1/2" />
          <Skeleton className="h-3.5 w-3/5" />
        </div>
      </div>
    </Status>
  );
}

/* ───────────────────────── Fakturering ───────────────────────── */

/** Fakturering: rubrik med månadsbläddring, fyra stegkort (≈106 px) och en tabell */
export function BillingSkeleton() {
  return (
    <Status>
      <Head
        eyebrow
        actions={
          <>
            <IconBtn />
            <IconBtn />
            <IconBtn />
          </>
        }
      />
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-3">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex h-[106px] flex-col justify-between rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center gap-2.5">
              <Skeleton className="size-6 rounded-full" />
              <Skeleton className="h-3.5 w-20" />
            </div>
            <div className="space-y-2">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-3 w-16" />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-8">
        <Skeleton className="mb-6 h-4 w-3/5" />
        <div className={CARD}>
          <div className="h-[41px] border-b border-line" />
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex h-[57px] items-center gap-3 border-b border-line px-5 last:border-0">
              <Skeleton className="size-4 rounded" />
              <Skeleton className="size-7 rounded-full" />
              <Skeleton className={`h-4 ${["w-32", "w-40", "w-28", "w-36"][i]}`} />
              <Skeleton className="ml-auto h-4 w-14" />
              <Skeleton className="h-4 w-20" />
            </div>
          ))}
        </div>
      </div>
    </Status>
  );
}

/** En faktura: tillbakalänk, rubrik med ikon, raderna och uppgifterna i en sidokolumn */
export function InvoiceSkeleton() {
  return (
    <Status className="space-y-6">
      <Skeleton className="h-4 w-24" />
      <div className="flex items-center gap-3">
        <Skeleton className="size-11 rounded-full" />
        <div className="space-y-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-3.5 w-36" />
        </div>
        <div className="ml-auto hidden gap-2 sm:flex">
          <Btn w="w-36" h="h-9" />
          <Btn w="w-36" h="h-9" />
        </div>
      </div>
      <Skeleton className="h-5 w-72" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          {[5, 7].map((rows, n) => (
            <div key={n} className={CARD}>
              <div className="flex h-[49px] items-center border-b border-line px-5">
                <Skeleton className="h-4 w-28" />
              </div>
              {Array.from({ length: rows }, (_, i) => (
                <div key={i} className="flex h-[45px] items-center gap-4 border-b border-line px-5 last:border-0">
                  <Skeleton className={`h-4 ${pick(i, n)}`} />
                  <Skeleton className="ml-auto h-4 w-12" />
                  <Skeleton className="h-4 w-16" />
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className={`${CARD} h-[520px]`}>
          <div className="flex h-[49px] items-center border-b border-line px-5">
            <Skeleton className="h-4 w-20" />
          </div>
          <div className="space-y-5 p-5">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="space-y-1.5">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-8 w-full" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </Status>
  );
}

/* ───────────────────────── Inbox, Mitt arbete, Anteckningar ───────────────────────── */

/** Kort i Inbox: 90 px högt, ikonruta 48 px, två textrader och plats för kryss */
function InboxCard({ i }: { i: number }) {
  return (
    <div className="flex items-center gap-1.5">
      <div className="flex min-w-0 flex-1 items-center gap-4 rounded-xl border border-line bg-surface px-5 py-5">
        <Skeleton className="size-12 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1 space-y-2.5">
          <Skeleton className={`h-4 ${["w-2/5", "w-1/2", "w-1/3"][i % 3]}`} />
          <Skeleton className={`h-3.5 ${["w-3/4", "w-3/5", "w-2/3"][i % 3]}`} />
        </div>
        <Skeleton className="hidden h-8 w-28 shrink-0 sm:block" />
      </div>
      <span className="w-[26px] shrink-0" aria-hidden />
    </div>
  );
}

export function InboxSkeleton() {
  return (
    <Status>
      <Head title="Inbox" actions={<Btn w="w-[159px]" h="h-[34px]" />} />
      <div className="space-y-8">
        {[3, 2].map((n, s) => (
          <section key={s}>
            <div className="mb-3 flex h-[23px] items-center">
              <Skeleton className="h-4 w-16" />
            </div>
            <ul className="space-y-2">
              {Array.from({ length: n }, (_, i) => (
                <li key={i}>
                  <InboxCard i={i + s} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Status>
  );
}

/** Rubrik över en lista: 23 px */
function SectionTitle({ w = "w-28" }: { w?: string }) {
  return (
    <div className="mb-3 flex h-[23px] items-center">
      <Skeleton className={`h-4 ${w}`} />
    </div>
  );
}

/** Ärenderad i Mitt arbete: 42 px, kolumnerna döljs på samma brytpunkter som i listan */
function WorkRow({ i }: { i: number }) {
  return (
    <li className="flex h-[42px] items-center gap-3 pl-5 pr-4">
      <Skeleton className="h-3.5 w-20 shrink-0" />
      <div className="min-w-0 flex-1">
        <Skeleton className={`h-3.5 ${pick(i)}`} />
      </div>
      <Skeleton className="hidden h-3.5 w-28 shrink-0 lg:block" />
      <Skeleton className="hidden h-3.5 w-14 shrink-0 lg:block" />
      <Skeleton className="hidden h-3.5 w-10 shrink-0 lg:block" />
      <Skeleton className="hidden h-3.5 w-20 shrink-0 2xl:block" />
      <Skeleton className="h-5 w-24 shrink-0 rounded-full" />
      <div className="flex w-14 shrink-0">
        <Skeleton className="size-7 rounded-full" />
      </div>
    </li>
  );
}

export function MyWorkSkeleton() {
  return (
    <Status>
      <Head title="Mitt arbete" />
      {/* Snabbuppgifter: rubrik och en ruta med inmatningsrad (46 px) */}
      <section className="mb-10">
        <SectionTitle w="w-36" />
        <div className="flex h-[46px] items-center gap-3 rounded-xl border border-line bg-surface px-5">
          <Skeleton className="size-4 shrink-0 rounded" />
          <Skeleton className="h-3.5 w-48" />
        </div>
      </section>
      <div className="space-y-10">
        {[4, 3].map((n, s) => (
          <section key={s}>
            <SectionTitle />
            <ul className={`divide-y divide-line ${CARD}`}>
              <li className="flex h-[34px] items-center gap-3 border-b border-line bg-subtle/50 pl-5 pr-4" aria-hidden>
                <Skeleton className="h-2.5 w-20 shrink-0 bg-line/40" />
                <div className="min-w-0 flex-1">
                  <Skeleton className="h-2.5 w-12 bg-line/40" />
                </div>
              </li>
              {Array.from({ length: n }, (_, i) => (
                <WorkRow key={i} i={i + s} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Status>
  );
}

/* ───────────────────────── Veckoplan, Allokering, Tid ───────────────────────── */

/**
 * Veckoplan. Roten fyller sidans höjd precis som riktiga vyn (lägg den i `<div className="page h-full">`).
 * Rubrik med datum, bläddringsknappar, veckorutnät med dagar i kolumner.
 */
export function WeekSkeleton() {
  // Några möten per dag, med olika höjd
  const events = [["h-16", "h-10"], ["h-10", "h-24", "h-12"], ["h-28"], ["h-14", "h-20"], ["h-12", "h-16", "h-10"]];
  return (
    <Status className="flex h-full flex-col">
      <Head
        eyebrow
        actions={
          <div className="mr-1 flex items-center gap-1">
            <IconBtn />
            <Skeleton className="h-[30px] w-12 rounded-md" />
            <IconBtn />
          </div>
        }
      />
      <div className="flex min-h-0 flex-1 gap-4">
        <div className={`min-w-0 flex-1 ${CARD}`}>
          <div className="grid h-full grid-cols-[56px_repeat(5,1fr)] grid-rows-[auto_1fr]">
            <div className="border-b border-line" />
            {["w-8", "w-7", "w-8", "w-7", "w-8"].map((w, i) => (
              <div key={i} className="space-y-1.5 border-b border-l border-line px-3 py-2.5">
                <Skeleton className={`h-2.5 ${w}`} />
                <Skeleton className="h-4 w-5" />
              </div>
            ))}
            <div />
            {events.map((col, i) => (
              <div key={i} className="space-y-2.5 border-l border-line p-2 pt-4">
                {col.map((h, j) => (
                  <Skeleton key={j} className={`w-full rounded-md ${h}`} />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </Status>
  );
}

/** Allokering: rubrik + knapp, tabell med person och åtta veckor (rubrikrad 61 px, rader 57 px) */
export function AllocationSkeleton() {
  return (
    <Status>
      <Head title="Allokering" actions={<Btn w="w-[123px]" h="h-9" />} />
      <div className={CARD}>
        <div className="min-w-[720px]">
          <div className="flex h-[61px] items-center border-b border-line">
            <div className="w-44 shrink-0 px-4">
              <Skeleton className="h-3.5 w-14" />
            </div>
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="flex flex-1 flex-col items-center gap-1.5">
                <Skeleton className="h-3.5 w-10" />
                <Skeleton className="h-3 w-14" />
              </div>
            ))}
          </div>
          {[0, 1, 2, 3].map((r) => (
            <div key={r} className="flex h-[57px] items-center border-b border-line last:border-b-0">
              <div className="flex w-44 shrink-0 items-center gap-2.5 px-4">
                <Skeleton className="size-7 shrink-0 rounded-full" />
                <Skeleton className={`h-3.5 ${["w-20", "w-24", "w-16", "w-20"][r]}`} />
              </div>
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="flex-1 p-1">
                  <Skeleton className="h-12 w-full bg-subtle" />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </Status>
  );
}

/** Tidrapportering: veckans tre nyckeltal (108 px) och sju dagrader (52 px) */
export function TimeSkeleton() {
  return (
    <Status>
      <Head
        eyebrow
        actions={
          <>
            <IconBtn />
            <IconBtn />
            <IconBtn />
            <IconBtn />
            <span className="ml-2">
              <Btn w="w-[106px]" h="h-[34px]" />
            </span>
          </>
        }
      />
      <dl className="mb-8 grid grid-cols-3 gap-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex h-[108px] flex-col rounded-xl border border-line bg-surface px-4 py-3">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="mt-2 h-6 w-24" />
            {i < 2 ? (
              <>
                <Skeleton className="mt-1.5 h-3 w-20" />
                <Skeleton className="mt-auto h-2 w-full rounded-full bg-subtle" />
              </>
            ) : (
              <Skeleton className="mt-1.5 h-3 w-28" />
            )}
          </div>
        ))}
      </dl>
      <ol className={`divide-y divide-line ${CARD}`}>
        {Array.from({ length: 7 }, (_, i) => (
          <li key={i} className="flex h-[52px] items-center gap-3 px-4 sm:gap-4 sm:px-5">
            <div className="w-28 shrink-0 sm:w-36">
              <Skeleton className={`h-4 ${i > 4 ? "w-16" : "w-24"}`} />
            </div>
            <Skeleton className="h-1.5 flex-1 rounded-full" />
            <div className="flex w-16 shrink-0 justify-end">
              <Skeleton className="h-4 w-10" />
            </div>
          </li>
        ))}
      </ol>
    </Status>
  );
}

/** Statistik: rubrik med verktygsrad, tabell med fyra rader och en summarad */
export function StatsSkeleton() {
  return (
    <Status>
      <Head
        eyebrow
        actions={
          <>
            <IconBtn />
            <IconBtn />
            <IconBtn />
            <Btn w="w-[139px]" h="h-[34px]" />
            <Btn w="w-[175px]" h="h-[34px]" />
            <Btn w="w-[142px]" h="h-[34px]" />
          </>
        }
      />
      <div className={CARD}>
        <div className="flex h-[41px] items-center border-b border-line px-5">
          <Skeleton className="h-3 w-16" />
          <div className="ml-auto flex">
            <div className="flex w-32 justify-end">
              <Skeleton className="h-3 w-16" />
            </div>
            <div className="flex w-32 justify-end">
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
        </div>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex h-[47px] items-center border-b border-line px-5">
            <Skeleton className={`h-4 ${["w-44", "w-56", "w-36", "w-48"][i]}`} />
            <div className="ml-auto flex">
              <div className="flex w-32 justify-end">
                <Skeleton className="h-4 w-12" />
              </div>
              <div className="flex w-32 justify-end">
                <Skeleton className="h-4 w-12" />
              </div>
            </div>
          </div>
        ))}
        <div className="flex h-[61px] items-center border-t border-line-strong bg-subtle px-5">
          <Skeleton className="h-5 w-16" />
          <div className="ml-auto flex">
            <div className="flex w-32 justify-end">
              <Skeleton className="h-5 w-14" />
            </div>
            <div className="flex w-32 justify-end">
              <Skeleton className="h-5 w-14" />
            </div>
          </div>
        </div>
      </div>
    </Status>
  );
}

/* ───────────────────────── Projekt ───────────────────────── */

/** Projektlistan: rubrik + knapp, sökfält (38 px) och rader (60 px med ikon) */
export function ProjectsSkeleton() {
  return (
    <Status>
      <Head title="Kunder" actions={<Btn w="w-[118px]" h="h-8" />} />
      <div className="mb-4 h-[38px] rounded-lg border border-line bg-surface" />
      <ul className={`divide-y divide-line ${CARD}`}>
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="flex items-center gap-4 px-5 py-4">
            <Skeleton className="size-7 shrink-0 rounded-md" />
            <div className="w-16 shrink-0">
              <Skeleton className="h-3 w-9" />
            </div>
            <div className="min-w-0 flex-1">
              <Skeleton className={`h-4 ${["w-48", "w-64", "w-40", "w-56", "w-44", "w-52"][i]} max-w-full`} />
            </div>
            <span className="w-4 shrink-0" aria-hidden />
          </li>
        ))}
      </ul>
    </Status>
  );
}

/** Flikarna på projektsidan. Namnen är fasta; siffrorna kommer med datan. */
const PROJECT_TABS = [
  { key: "bradet", label: "Brädet", count: false },
  { key: "backlog", label: "Backlog", count: true },
  { key: "avslutade", label: "Avslutade", count: true },
  { key: "epics", label: "Epics", count: true },
  { key: "releaser", label: "Releaser", count: true },
  { key: "dokument", label: "Dokument", count: false },
  { key: "anvandare", label: "Användare", count: true },
] as const;

export type ProjectTab = (typeof PROJECT_TABS)[number]["key"];

/** Bräde: summeringsrad, filterrad och fyra kolumner med kort */
function BoardBody() {
  return (
    <div className="flex h-[calc(100dvh-14rem)] min-h-[30rem] flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div className="flex h-12 items-center gap-4">
          <Skeleton className="h-4 w-64" />
          <Skeleton className="ml-auto h-7 w-28" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-[34px] w-52 rounded-md" />
          <Skeleton className="h-[34px] w-28 rounded-md" />
          <Skeleton className="h-[34px] w-24 rounded-md" />
        </div>
        <div className="flex min-h-0 flex-1 gap-4 overflow-hidden">
          {[3, 2, 3, 1].map((cards, i) => (
            <div key={i} className="flex w-72 shrink-0 flex-col rounded-xl bg-subtle">
              <div className="flex items-center gap-2 px-3 pb-2 pt-3">
                <Skeleton className="size-2 rounded-full" />
                <Skeleton className="h-3.5 w-20" />
              </div>
              <div className="flex flex-col gap-2 px-2 pb-2">
                {Array.from({ length: cards }, (_, j) => (
                  <div key={j} className="rounded-lg border border-line bg-surface px-3 py-2.5">
                    <Skeleton className={`h-3.5 ${["w-5/6", "w-2/3", "w-3/4"][(i + j) % 3]}`} />
                    <div className="mt-2 flex items-center gap-2">
                      <Skeleton className="h-4 w-11" />
                      <Skeleton className="h-3 w-6" />
                      <Skeleton className="ml-auto size-7 rounded-full" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Backlog och Avslutade: filterrad, sektionsrubrik och lista med rader */
function TaskListBody() {
  return (
    <div>
      <div className="mb-5 flex items-center gap-2">
        <Skeleton className="h-[34px] w-52 rounded-md" />
        <Skeleton className="h-[34px] w-32 rounded-md" />
        <Skeleton className="ml-1 h-[34px] w-24 rounded-md" />
      </div>
      <div className="space-y-6">
        <section>
          <div className="flex h-[23px] items-center">
            <Skeleton className="h-4 w-32" />
          </div>
          <ul className={`mt-2 divide-y divide-line ${CARD}`}>
            {Array.from({ length: 5 }, (_, i) => (
              <WorkRow key={i} i={i} />
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** Epics, Releaser och Dokument: några rader med ikonruta, titel och beskrivning */
function RowsBody() {
  return (
    <ul className={`divide-y divide-line ${CARD}`}>
      {Array.from({ length: 4 }, (_, i) => (
        <li key={i} className="flex items-center gap-4 px-5 py-4">
          <Skeleton className="size-7 shrink-0 rounded-md" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className={`h-4 ${pick(i, 1)}`} />
            <Skeleton className="h-3 w-1/4" />
          </div>
          <Skeleton className="hidden h-5 w-16 rounded-full sm:block" />
        </li>
      ))}
    </ul>
  );
}

/** Användare (projektmedlemmar): rund avatar, namn/e-post och en roll-etikett, som ProjectMembers */
function MembersBody() {
  return (
    <ul className={`divide-y divide-line ${CARD}`}>
      {Array.from({ length: 4 }, (_, i) => (
        <li key={i} className="flex items-center gap-3 px-5 py-2.5">
          <Skeleton className="size-7 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className={`h-3.5 ${["w-32", "w-40", "w-28", "w-36"][i]}`} />
            <Skeleton className="h-3 w-48 max-w-full" />
          </div>
          <Skeleton className="h-5 w-16 rounded-full" />
        </li>
      ))}
    </ul>
  );
}

/**
 * Projektsidan: ikon och namn, flikarna och innehållet för den aktuella fliken.
 * Flikens namn kommer in som `tab` (från adressen) så rätt innehåll visas.
 */
export function ProjectSkeleton({ tab = "bradet" }: { tab?: string }) {
  const tr = useT();
  const active: ProjectTab = PROJECT_TABS.find((t) => t.key === tab)?.key ?? "bradet";
  return (
    <Status>
      <header className="flex items-center justify-between gap-4 pb-8">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <Skeleton className="size-11 shrink-0 rounded-xl" />
          <Skeleton className="h-7 w-56" />
        </div>
      </header>
      {/* Kunder har flikarna i sidomenyn – dölj skelettets flikrad när kundens meny finns på sidan */}
      <nav aria-hidden className="mb-8 flex gap-6 overflow-hidden border-b border-line group-has-[[data-customer-nav]]/app:hidden">
        {PROJECT_TABS.map((t) => (
          <span
            key={t.key}
            className={`-mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-[3px] pb-2.5 text-sm ${
              t.key === active ? "border-primary font-medium text-ink" : "border-transparent text-muted"
            }`}
          >
            {tr(t.label)}
            {t.count && <Skeleton className="h-3 w-2" />}
          </span>
        ))}
      </nav>
      {active === "bradet" ? <BoardBody /> : active === "backlog" || active === "avslutade" ? <TaskListBody /> : active === "anvandare" ? <MembersBody /> : <RowsBody />}
    </Status>
  );
}

/* ───────────────────────── Prospekt ───────────────────────── */

/** Antal kort per kolumn i skelettet: flest längst till vänster, som en vanlig pipeline */
const PROSPECT_CARDS = [3, 2, 2, 1, 1, 0];

/**
 * Prospekt: riktig rubrik och knapp, tre siffror, sök och vyväljare, och tavlans sex kolumner
 * med riktiga namn och färgprickar (samma mått som ProspectBoard).
 */
export function ProspectsSkeleton() {
  const tr = useT();
  return (
    <Status className="flex min-h-0 flex-1 flex-col">
      <Head title="Prospekt" actions={<Btn w="w-32" />} />
      <div className="mb-5 flex flex-wrap items-center gap-x-8 gap-y-3">
        {["Öppen pipeline", "Vunna", "Att följa upp"].map((label) => (
          <div key={label}>
            <span className="block text-xs text-muted">{tr(label)}</span>
            <div className="mt-0.5 flex h-7 items-center gap-2">
              <Skeleton className="h-5 w-16" />
              <Skeleton className="h-3 w-12" />
            </div>
          </div>
        ))}
      </div>
      <div className="mb-3 flex items-center gap-2">
        <Skeleton className="h-[34px] w-60" />
        <Skeleton className="ml-2 size-7 rounded-full" />
        <Skeleton className="ml-auto h-8 w-[60px]" />
      </div>
      <div className="-mx-1 flex min-h-[420px] flex-1 gap-3 overflow-hidden px-1 pb-2">
        {PROSPECT_STATUSES.map((s, col) => (
          <section key={s.key} className={`flex shrink-0 flex-col rounded-xl bg-subtle ${isOpen(s.key) ? "w-[17rem]" : "w-64"}`}>
            <header className="flex items-center gap-2 px-3 pb-2 pt-3">
              <span className={`size-2 rounded-full ${s.dot}`} aria-hidden />
              <span className="text-sm font-medium">{tr(s.label)}</span>
            </header>
            <div className="flex flex-col gap-2 px-2 pb-2">
              {Array.from({ length: PROSPECT_CARDS[col] }, (_, i) => (
                <div key={i} className="rounded-lg border border-line bg-surface px-3 py-2.5 shadow-card">
                  <Skeleton className={`h-4 ${pick(i, col)}`} />
                  <Skeleton className={`mt-2 h-3 ${pick(i, col + 2)}`} />
                  <div className="mt-3 flex items-center justify-between">
                    <Skeleton className="h-3 w-12" />
                    <Skeleton className="size-6 rounded-full" />
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Status>
  );
}

/* ───────────────────────── Användare, Inställningar ───────────────────────── */

/**
 * Användare: flikar och lista. Rubriken med knappen ligger utanför, så bara det som laddas här.
 * Flikarna har fasta namn.
 */
export function UsersSkeleton() {
  const tr = useT();
  return (
    <Status>
      <nav aria-hidden className="mb-6 flex gap-6 border-b border-line">
        {[
          { label: "Användare", active: true },
          { label: "Inbjudna", active: false },
        ].map((t) => (
          <span
            key={t.label}
            className={`-mb-px flex items-center gap-1.5 border-b-[3px] pb-2.5 text-sm ${
              t.active ? "border-primary font-medium text-ink" : "border-transparent text-muted"
            }`}
          >
            {tr(t.label)}
            <Skeleton className="h-4 w-6 rounded-full" />
          </span>
        ))}
      </nav>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="h-[38px] min-w-[220px] flex-1 rounded-lg border border-line bg-surface" />
          <Skeleton className="h-[38px] w-28 rounded-lg" />
        </div>
        <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
          {Array.from({ length: 5 }, (_, i) => (
            <li key={i} className="flex items-center gap-3 px-5 py-2.5">
              <Skeleton className="size-9 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <Skeleton className={`h-3.5 ${["w-32", "w-40", "w-28", "w-36", "w-44"][i]}`} />
                <Skeleton className="h-3 w-48 max-w-full" />
              </div>
              <Skeleton className="hidden h-3 w-16 sm:block" />
              <Skeleton className="h-5 w-16 rounded-full" />
            </li>
          ))}
        </ul>
      </div>
    </Status>
  );
}

/** Profilinställningar: rubrik, fyra flikar och Min profil (avatar, formulär, språk). Texten är översatt, så här bara staplar. */
/** Funktioner: en lista med namn, beskrivning och reglage. */
export function FeaturesSkeleton() {
  return (
    <Status>
      <Head title="Funktioner" />
      <ul className="max-w-2xl divide-y divide-line rounded-xl border border-line bg-surface">
        {Array.from({ length: 7 }, (_, i) => (
          <li key={i} className="flex items-start gap-4 px-5 py-4">
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className={`h-3.5 ${["w-36", "w-28", "w-24", "w-32", "w-28", "w-32", "w-28"][i]}`} />
              <Skeleton className={`h-3 ${["w-80", "w-64", "w-72", "w-80", "w-72", "w-80", "w-72"][i]} max-w-full`} />
            </div>
            <Skeleton className="mt-0.5 h-5 w-9 rounded-full" />
          </li>
        ))}
      </ul>
    </Status>
  );
}

export function SettingsSkeleton() {
  return (
    <Status>
      <Head />
      <nav aria-hidden className="mb-10 flex gap-6 overflow-hidden border-b border-line">
        {["w-16", "w-20", "w-12", "w-11"].map((w, i) => (
          <span key={i} className={`-mb-px inline-flex h-[35px] items-start border-b-[3px] ${i === 0 ? "border-primary" : "border-transparent"}`}>
            <Skeleton className={`mt-1 h-4 ${w}`} />
          </span>
        ))}
      </nav>
      <div className="space-y-10">
        <section>
          <Skeleton className="h-3 w-20" />
          <div className="mb-10 mt-4 flex items-center gap-5">
            <Skeleton className="size-24 shrink-0 rounded-full" />
            <div className="space-y-2.5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-8 w-32" />
            </div>
          </div>
          <Skeleton className="h-3 w-24" />
          <div className="mt-4 flex gap-3">
            <div className="h-[41px] w-72 max-w-full rounded-lg border border-line bg-surface" />
            <Skeleton className="h-[41px] w-20 rounded-lg" />
          </div>
          <Skeleton className="mt-10 h-3 w-16" />
          <div className="mt-4 h-[41px] w-56 rounded-lg border border-line bg-surface" />
        </section>
        <section>
          <Skeleton className="h-3 w-14" />
          <Skeleton className="mt-4 h-[38px] w-[158px] rounded-lg" />
        </section>
      </div>
    </Status>
  );
}

/* ───────────────────────── Sidopanelen ───────────────────────── */

/** Kommentarer i ärendepanelen medan de hämtas: samma kort som riktiga kommentarer. */
export function PanelSkeleton() {
  const tr = useT();
  return (
    <ol className="space-y-3" role="status" aria-label={tr("Laddar")}>
      {[0, 1].map((i) => (
        <li key={i} className="flex gap-3 rounded-xl border border-line p-3.5">
          <Skeleton className="size-7 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3 w-12" />
            </div>
            <div className="mt-2 space-y-2">
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className={`h-3.5 ${i ? "w-1/2" : "w-4/5"}`} />
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

/* ───────────────────────── Support ───────────────────────── */

/** Box med rubrik, undertext och en ring – samma mått som diagrammen på Support. */
function ChartCard({ bars = false }: { bars?: boolean }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-line bg-surface p-5">
      <Skeleton className="h-3.5 w-28" />
      <Skeleton className="mt-1.5 h-3 w-24" />
      <div className="mt-3 flex h-32 w-full items-center justify-center">
        {bars ? (
          <div className="flex h-24 w-full items-end gap-3">
            {["h-2/5", "h-2/5", "h-4/5", "h-4/5"].map((h, i) => (
              <Skeleton key={i} className={`${h} flex-1 rounded-b-none rounded-t-[4px]`} />
            ))}
          </div>
        ) : (
          <div className="size-32 animate-pulse rounded-full border-[21px] border-line/70" aria-hidden />
        )}
      </div>
    </div>
  );
}

/** Support: rubrik, tre diagram (sist på mobil), filterrad och ärendelista. */
export function SupportSkeleton() {
  return (
    <Status>
      <header className="flex items-center justify-between gap-4 pb-8">
        <div>
          <Skeleton className="h-8 w-32" />
          <div className="mt-2 flex items-center gap-2">
            <Skeleton className="size-7 rounded-full" />
            <Skeleton className="h-3.5 w-40" />
          </div>
        </div>
        <IconBtn />
      </header>
      <div className="flex flex-col gap-10">
        <div className="order-last grid gap-4 md:order-none md:grid-cols-3">
          <ChartCard />
          <ChartCard />
          <ChartCard bars />
        </div>
        <div>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Btn w="w-44" />
            <Btn w="w-48" />
            <Btn w="w-20" />
            <Btn w="w-16" />
            <Btn w="w-16" />
          </div>
          <div className={CARD}>
            <div className="flex h-[33px] items-center border-b border-line px-4">
              <Skeleton className="ml-8 h-3 w-14" />
            </div>
            <ul className="divide-y divide-line">
              {Array.from({ length: 6 }, (_, i) => (
                <li key={i} className="flex h-[53px] items-center gap-4 px-4">
                  <Skeleton className="size-4 shrink-0" />
                  <Skeleton className="h-4 w-14 shrink-0" />
                  <Skeleton className={`h-4 ${pick(i)} max-w-80`} />
                  <Skeleton className="ml-auto hidden h-5 w-20 rounded-full md:block" />
                  <Skeleton className="h-5 w-20 rounded" />
                  <Skeleton className="size-7 shrink-0 rounded-full" />
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </Status>
  );
}
