"use client";

import { useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AtSign, Bold, Code, Hash, Italic, List, ListOrdered, Quote, Strikethrough, type LucideIcon } from "lucide-react";
import { searchTasks } from "@/lib/actions/tasks";
import type { Person, TaskRef } from "@/lib/types";
import { TASK_STATUS } from "./TaskChip";
import { useT } from "./LocaleProvider";

/*
 * Kommentarsfält med riktig formatering: @person och #ärende blir kort direkt i fältet, och knappraden
 * ger fet, kursiv, genomstruken, kod, listor och citat. Texten sparas som samma enkla text som förut
 * (**fet**, _kursiv_, ~~genomstruken~~, `kod`, "- " punkt, "1. " nummer, "> " citat, @Namn, NYCKEL-12),
 * så att MentionText visar den likadant efteråt och gamla kommentarer fungerar som vanligt.
 */

export type CommentEditorHandle = { clear: () => void; focus: () => void };

type Candidate = { id: string; label: string; sub?: string; task?: TaskRef };
type Query = { trigger: "@" | "#"; node: Text; start: number; text: string };

const nameOf = (p: Person) => p.full_name ?? p.email ?? "";

/** Lucides "square-check" som ren SVG, så att ärendekortet i fältet ser ut som TaskChip */
const CHECK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="shrink-0 text-leaf-900"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="m9 12 2 2 4-4"/></svg>';

function mentionNode(name: string) {
  const el = document.createElement("span");
  el.contentEditable = "false";
  el.dataset.mention = name;
  el.className = "mention-chip";
  el.textContent = `@${name}`;
  return el;
}

function taskNode(task: TaskRef, statusLabel: string) {
  const el = document.createElement("span");
  el.contentEditable = "false";
  el.dataset.task = task.key ?? "";
  el.className =
    "mx-0.5 inline-flex max-w-full items-center gap-1.5 rounded-md border border-line bg-surface px-1.5 py-0.5 align-middle text-sm leading-5";
  const title = document.createElement("span");
  title.className = `min-w-0 truncate font-medium text-primary ${task.status === "done" ? "line-through decoration-primary/40" : ""}`;
  title.textContent = `${task.key}: ${task.title}`;
  const status = document.createElement("span");
  status.className = `shrink-0 whitespace-nowrap rounded border px-1.5 py-px text-[11px] font-medium ${TASK_STATUS[task.status].tag}`;
  status.textContent = statusLabel;
  el.innerHTML = CHECK_SVG;
  el.append(title, status);
  return el;
}

/** Inline-delar (text, fetstil, kort …) till sparad text */
function inline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").replace(/ /g, " ").replace(/​/g, "");
  if (!(node instanceof HTMLElement)) return "";
  if (node.dataset.mention) return `@${node.dataset.mention}`;
  if (node.dataset.task !== undefined) return node.dataset.task;
  if (node.tagName === "BR") return "\n";
  const inner = [...node.childNodes].map(inline).join("");
  if (!inner.trim()) return inner;
  const wrap = (m: string, close = m) => {
    // Markeringen ska sitta tätt mot texten: "**fet** " och inte "**fet **"
    const lead = inner.match(/^\s*/)![0];
    const trail = inner.match(/\s*$/)![0];
    return `${lead}${m}${inner.trim()}${close}${trail}`;
  };
  const tag = node.tagName;
  const style = node.style;
  if (tag === "CODE") return wrap("`");
  if (tag === "B" || tag === "STRONG" || Number(style.fontWeight) >= 600 || style.fontWeight === "bold") return wrap("**");
  if (tag === "I" || tag === "EM" || style.fontStyle === "italic") return wrap("_");
  if (tag === "S" || tag === "STRIKE" || tag === "DEL" || style.textDecoration.includes("line-through")) return wrap("~~");
  return inner;
}

/** Hela fältet till sparad text: block blir rader, listor "- " / "1. " och citat "> " */
function serialize(root: HTMLElement): string {
  const lines: string[] = [];
  let current = "";
  const flush = () => {
    lines.push(current);
    current = "";
  };
  const walk = (node: Node, prefix?: string) => {
    if (!(node instanceof HTMLElement) || node.dataset.mention || node.dataset.task !== undefined || !/^(DIV|P|UL|OL|LI|BLOCKQUOTE)$/.test(node.tagName)) {
      current += inline(node);
      return;
    }
    if (current) flush();
    if (node.tagName === "UL" || node.tagName === "OL") {
      [...node.children].forEach((li, i) => {
        // Listan behåller sitt första nummer (t.ex. "3. …"), så att en sparad text inte numreras om
        current = node.tagName === "UL" ? "- " : `${(node as HTMLOListElement).start + i}. `;
        li.childNodes.forEach((c) => walk(c));
        flush();
      });
      return;
    }
    if (node.tagName === "BLOCKQUOTE") {
      const inner = serialize(node).split("\n");
      lines.push(...inner.map((l) => `> ${l}`));
      return;
    }
    if (prefix) current = prefix;
    node.childNodes.forEach((c) => walk(c));
    // En tom rad i fältet (<div><br></div>) ger en tom rad i texten
    if (current.endsWith("\n")) current = current.slice(0, -1);
    flush();
  };
  root.childNodes.forEach((c) => walk(c));
  if (current) flush();
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\n+|\s+$/g, "");
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** En rad sparad text till fältets HTML – samma regler som MentionText visar texten med */
const inlineHtml = (s: string) =>
  escapeHtml(s)
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/~~([^~\n]+)~~/g, "<s>$1</s>")
    .replace(/(?<![\w])_([^_\n]+)_(?![\w])/g, "<i>$1</i>");

/** Sparad text till fältets innehåll (motsatsen till serialize), så att en befintlig text går att redigera */
function toHtml(text: string): string {
  const out: string[] = [];
  const rows = text.split("\n");
  for (let i = 0; i < rows.length; ) {
    const take = (re: RegExp) => {
      const items: string[] = [];
      while (i < rows.length && re.test(rows[i])) items.push(rows[i++].replace(re, ""));
      return items;
    };
    if (/^- /.test(rows[i])) out.push(`<ul>${take(/^- /).map((r) => `<li>${inlineHtml(r)}</li>`).join("")}</ul>`);
    else if (/^\d+\. /.test(rows[i])) out.push(`<ol start="${parseInt(rows[i], 10)}">${take(/^\d+\. /).map((r) => `<li>${inlineHtml(r)}</li>`).join("")}</ol>`);
    else if (/^> /.test(rows[i])) out.push(`<blockquote>${take(/^> /).map((r) => `<div>${inlineHtml(r) || "<br>"}</div>`).join("")}</blockquote>`);
    else out.push(`<div>${inlineHtml(rows[i++]) || "<br>"}</div>`);
  }
  return out.join("");
}

/**
 * Listor och citat bygger om raden, och då hoppar markören till radens början. Före kommandot läggs
 * en osynlig markör där markören står, och efteråt flyttas markören tillbaka dit och markören tas bort.
 */
function markCaret(root: HTMLElement): HTMLElement | null {
  const sel = document.getSelection();
  if (!sel?.rangeCount || !sel.isCollapsed || !root.contains(sel.anchorNode)) return null;
  const marker = document.createElement("span");
  marker.dataset.caret = "";
  marker.textContent = "\u200b";
  const range = sel.getRangeAt(0);
  range.insertNode(marker);
  range.setStartAfter(marker);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
  return marker;
}

function returnToCaret(root: HTMLElement) {
  const marker = root.querySelector<HTMLElement>("[data-caret]");
  if (!marker) return;
  const range = document.createRange();
  range.setStartBefore(marker);
  range.collapse(true);
  const parent = marker.parentNode;
  marker.remove();
  // En rad som bara hade markören behöver en <br> för att gå att skriva i
  if (parent instanceof HTMLElement && !parent.textContent && !parent.querySelector("br")) parent.append(document.createElement("br"));
  const sel = document.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

const TOOLS: { cmd: string; icon: LucideIcon; label: string; key?: string }[] = [
  { cmd: "bold", icon: Bold, label: "Fet text", key: "B" },
  { cmd: "italic", icon: Italic, label: "Kursiv", key: "I" },
  { cmd: "strikeThrough", icon: Strikethrough, label: "Genomstruken" },
  { cmd: "code", icon: Code, label: "Kod" },
  { cmd: "insertUnorderedList", icon: List, label: "Punktlista" },
  { cmd: "insertOrderedList", icon: ListOrdered, label: "Numrerad lista" },
  { cmd: "quote", icon: Quote, label: "Citat" },
  { cmd: "mention", icon: AtSign, label: "Nämn någon" },
  { cmd: "task", icon: Hash, label: "Länka ett ärende" },
];

export function CommentEditor({
  people,
  excludeTaskId,
  onChange,
  onSubmit,
  placeholder,
  label,
  ref,
  initialText,
  autoFocus = false,
  onBlur,
  variant = "comment",
  minHeight,
}: {
  people: Person[];
  /** Ärendet som kommenteras – föreslås inte sig självt */
  excludeTaskId?: string;
  onChange: (text: string) => void;
  /** Cmd/Ctrl + Enter */
  onSubmit: () => void;
  placeholder: string;
  label: string;
  ref?: React.Ref<CommentEditorHandle>;
  /** Text som redan finns (t.ex. en beskrivning) och ska gå att redigera */
  initialText?: string;
  autoFocus?: boolean;
  onBlur?: () => void;
  /** "description": samma mått som beskrivningsrutan, och knappraden svävar ovanför till höger så att höjden inte ändras */
  variant?: "comment" | "description";
  /** Rutans lägsta höjd i punkter, ram inräknad – så att den är lika hög som det den ersätter */
  minHeight?: number;
}) {
  const tr = useT();
  const editor = useRef<HTMLDivElement>(null);
  const [empty, setEmpty] = useState(!initialText?.trim());
  const [focused, setFocused] = useState(false);
  const desc = variant === "description";

  // Fyll fältet med den befintliga texten en gång, och ställ markören sist
  const start = useRef({ text: initialText, focus: autoFocus });
  useEffect(() => {
    const root = editor.current;
    if (!root) return;
    if (start.current.text?.trim()) root.innerHTML = toHtml(start.current.text);
    if (!start.current.focus) return;
    root.focus();
    const range = document.createRange();
    range.selectNodeContents(root);
    range.collapse(false);
    const sel = document.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }, []);
  const [activeTools, setActiveTools] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState<Query | null>(null);
  const [active, setActive] = useState(0);
  const [taskMatches, setTaskMatches] = useState<TaskRef[]>([]);
  const [listPos, setListPos] = useState<React.CSSProperties | null>(null);

  useImperativeHandle(ref, () => ({
    clear: () => {
      if (editor.current) editor.current.innerHTML = "";
      setEmpty(true);
      setQuery(null);
    },
    focus: () => editor.current?.focus(),
  }));

  // Markeringen i texten sparas när fokus går till knappraden, så att en knapp påverkar rätt text
  const selection = useRef<Range | null>(null);
  const [tool, setTool] = useState(0); // knappen i raden som nås med Tab (pilarna byter)
  const listId = useId();

  const personMatches = query?.trigger === "@" ? people.filter((p) => nameOf(p).toLowerCase().includes(query.text.toLowerCase())).slice(0, 6) : [];
  const matches: Candidate[] =
    query?.trigger === "#"
      ? taskMatches.map((t) => ({ id: t.id, label: t.key ?? t.title, sub: t.key ? t.title : undefined, task: t }))
      : personMatches.map((p) => ({ id: p.id, label: nameOf(p) }));

  // # söker ärenden på servern (titel eller nyckel), en kort stund efter att man slutat skriva
  const taskQuery = query?.trigger === "#" ? query.text : null;
  useEffect(() => {
    if (taskQuery === null) return;
    let alive = true;
    const id = setTimeout(() => {
      searchTasks(taskQuery, excludeTaskId)
        .then((found) => alive && setTaskMatches(found.filter((t) => t.key)))
        .catch(() => alive && setTaskMatches([]));
    }, 150);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [taskQuery, excludeTaskId]);

  // Knapparna visar om markeringen redan är fet, kursiv osv.
  useEffect(() => {
    if (!focused) return;
    const update = () => {
      const on = new Set<string>();
      for (const t of ["bold", "italic", "strikeThrough", "insertUnorderedList", "insertOrderedList"]) {
        try {
          if (document.queryCommandState(t)) on.add(t);
        } catch {
          // äldre webbläsare – knappen markeras bara inte
        }
      }
      const node = document.getSelection()?.anchorNode;
      const el = node instanceof HTMLElement ? node : node?.parentElement;
      if (el?.closest("code") && editor.current?.contains(el)) on.add("code");
      if (el?.closest("blockquote") && editor.current?.contains(el)) on.add("quote");
      setActiveTools(on);
    };
    document.addEventListener("selectionchange", update);
    return () => document.removeEventListener("selectionchange", update);
  }, [focused]);

  function changed() {
    const root = editor.current;
    if (!root) return;
    const text = serialize(root);
    setEmpty(!text && !root.querySelector("[data-mention],[data-task],li,blockquote"));
    onChange(text);
  }

  /** Letar efter "@namn" eller "#sök" precis före markören */
  function detect() {
    const sel = document.getSelection();
    const node = sel?.anchorNode;
    if (!sel?.isCollapsed || !node || node.nodeType !== Node.TEXT_NODE || !editor.current?.contains(node)) return setQuery(null);
    const before = (node.textContent ?? "").slice(0, sel.anchorOffset);
    const m = /(?:^|[\s ])([@#])([^\s @#]{0,30}(?:[  ][^\s @#]{0,30})?)$/.exec(before);
    if (!m || (m[1] === "#" && /[  ]/.test(m[2]))) return setQuery(null);
    const start = sel.anchorOffset - m[2].length - 1;
    setQuery({ trigger: m[1] as "@" | "#", node: node as Text, start, text: m[2].replace(/ /g, " ") });
    setActive(0);
    // Listan läggs vid markören, ovanför om det inte får plats under
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start);
    const r = range.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.left, window.innerWidth - 264));
    setListPos(window.innerHeight - r.bottom < 240 ? { left, bottom: window.innerHeight - r.top + 6 } : { left, top: r.bottom + 6 });
  }

  function pick(c: Candidate) {
    if (!query) return;
    const sel = document.getSelection();
    const end = sel?.anchorNode === query.node ? sel.anchorOffset : query.start + 1 + query.text.length;
    const range = document.createRange();
    range.setStart(query.node, query.start);
    range.setEnd(query.node, Math.min(end, query.node.length));
    range.deleteContents();
    const chip = c.task ? taskNode(c.task, tr(TASK_STATUS[c.task.status].label)) : mentionNode(c.label);
    const space = document.createTextNode(" ");
    range.insertNode(space);
    range.insertNode(chip);
    const after = document.createRange();
    after.setStart(space, 1);
    after.collapse(true);
    sel?.removeAllRanges();
    sel?.addRange(after);
    setQuery(null);
    editor.current?.focus();
    changed();
  }

  function run(cmd: string) {
    const kept = selection.current;
    selection.current = null;
    if (document.activeElement !== editor.current) {
      editor.current?.focus();
      if (kept && editor.current?.contains(kept.commonAncestorContainer)) {
        const sel = document.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(kept);
      }
    }
    if (cmd === "code") {
      const sel = document.getSelection();
      const node = sel?.anchorNode;
      const el = node instanceof HTMLElement ? node : node?.parentElement;
      const existing = el?.closest("code");
      if (existing && editor.current?.contains(existing)) {
        existing.replaceWith(...existing.childNodes);
      } else if (sel && !sel.isCollapsed) {
        const range = sel.getRangeAt(0);
        const code = document.createElement("code");
        code.append(range.extractContents());
        range.insertNode(code);
        sel.selectAllChildren(code);
      } else {
        document.execCommand("insertHTML", false, `<code>${tr("kod")}</code>&nbsp;`);
      }
    } else if (cmd === "mention" || cmd === "task") {
      // Skriver @ eller # (med ett mellanslag före om det behövs) och öppnar listan direkt
      const sel = document.getSelection();
      const node = sel?.anchorNode;
      const before = node?.nodeType === Node.TEXT_NODE ? (node.textContent ?? "").slice(0, sel!.anchorOffset) : "";
      const needsSpace = before.length > 0 && !/[\s\u00a0]$/.test(before);
      document.execCommand("insertText", false, `${needsSpace ? " " : ""}${cmd === "mention" ? "@" : "#"}`);
      changed();
      detect();
      return;
    } else {
      // Listor och citat bygger om raden, och då hoppar markören till början – lägg tillbaka den där den var
      const block = cmd === "quote" || cmd === "insertUnorderedList" || cmd === "insertOrderedList";
      if (block && editor.current) markCaret(editor.current);
      if (cmd === "quote") {
        const node = document.getSelection()?.anchorNode;
        const el = node instanceof HTMLElement ? node : node?.parentElement;
        document.execCommand("formatBlock", false, el?.closest("blockquote") ? "div" : "blockquote");
      } else {
        document.execCommand(cmd);
      }
      if (block && editor.current) returnToCaret(editor.current);
    }
    changed();
  }

  return (
    <div
      className={`relative rounded-lg border bg-surface transition-colors ${desc ? "mt-2" : ""} ${focused ? "border-primary" : "border-line"}`}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        // Fokus går mellan texten och knapparna: fältet är fortfarande i bruk
        if (e.currentTarget.contains(e.relatedTarget)) return;
        setFocused(false);
        onBlur?.();
      }}
    >
      <div className="relative">
        {empty && (
          <span className={`pointer-events-none absolute text-muted ${desc ? "left-3 top-2.5 text-sm leading-relaxed" : "left-4 top-3 text-base leading-7 sm:text-[15px]"}`}>
            {placeholder}
          </span>
        )}
        <div
          ref={editor}
          role="textbox"
          aria-multiline="true"
          aria-label={label}
          contentEditable
          suppressContentEditableWarning
          style={minHeight ? { minHeight: minHeight - 2 } : undefined}
          aria-autocomplete="list"
          aria-controls={query && matches.length ? listId : undefined}
          aria-activedescendant={query && active < matches.length ? `${listId}-${active}` : undefined}
          onBlur={(e) => {
            const sel = document.getSelection();
            selection.current = sel?.rangeCount && e.currentTarget.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
            setTimeout(() => setQuery(null), 120);
          }}
          onInput={() => {
            changed();
            detect();
          }}
          onKeyUp={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") detect();
          }}
          onPaste={(e) => {
            // Bara ren text – inga färger eller typsnitt från andra program
            e.preventDefault();
            document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
          }}
          onKeyDown={(e) => {
            if (query && matches.length) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => (a + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                pick(matches[active]);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault(); // panelen runt om ska inte stängas av samma tryck
                e.stopPropagation();
                setQuery(null);
                return;
              }
            }
            if (e.key === "Escape" && desc) {
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.blur();
              return;
            }
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              onSubmit();
              return;
            }
            const tool = TOOLS.find((t) => t.key && (e.metaKey || e.ctrlKey) && e.key.toUpperCase() === t.key);
            if (tool) {
              e.preventDefault();
              run(tool.cmd);
            }
          }}
          className={`comment-editor text-ink outline-none ${desc ? "min-h-[126px] px-3 py-2.5 text-sm leading-relaxed" : "max-h-72 min-h-24 overflow-y-auto px-4 py-3 text-base leading-7 sm:text-[15px]"}`}
        />
      </div>

      {/* Formatering – knapparna tar inte fokus, så markeringen i texten finns kvar */}
      <div
        role="toolbar"
        aria-label={tr("Formatering")}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            editor.current?.focus();
            return;
          }
          const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          const next = (tool + step + TOOLS.length) % TOOLS.length;
          setTool(next);
          e.currentTarget.querySelectorAll("button")[next]?.focus();
        }}
        className={desc ? "absolute bottom-full right-0 mb-2 flex items-center gap-0.5" : "flex items-center gap-0.5 border-t border-line px-2 py-1"}
      >
        {TOOLS.map((t, i) => (
          <button
            key={t.cmd}
            type="button"
            tabIndex={i === tool ? 0 : -1}
            onMouseDown={(e) => {
              e.preventDefault();
              run(t.cmd);
            }}
            // Enter/mellanslag och skärmläsare ger ett klick utan mustryck (detail 0)
            onClick={(e) => e.detail === 0 && run(t.cmd)}
            aria-label={tr(t.label)}
            aria-pressed={activeTools.has(t.cmd)}
            title={t.key ? `${tr(t.label)} (⌘${t.key})` : tr(t.label)}
            className={`rounded p-1.5 hover:bg-subtle hover:text-ink ${activeTools.has(t.cmd) ? "bg-subtle text-ink" : "text-muted"} ${t.cmd === "mention" ? "ml-2" : ""} ${desc ? "!p-1" : ""}`}
          >
            <t.icon size={14} />
          </button>
        ))}
      </div>

      {query &&
        matches.length > 0 &&
        listPos &&
        createPortal(
          <ul
            id={listId}
            role="listbox"
            aria-label={query.trigger === "#" ? tr("Länka ett ärende") : tr("Nämn en person")}
            style={listPos}
            className="fixed z-[60] w-64 rounded-lg border border-line bg-surface p-1 shadow-lg"
          >
            {matches.map((c, i) => (
              <li
                key={c.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(c);
                }}
                onMouseEnter={() => setActive(i)}
                className={`flex cursor-pointer items-center gap-1.5 truncate rounded-md px-2 py-1.5 text-sm ${i === active ? "bg-subtle" : ""}`}
              >
                <span className="shrink-0">{c.label}</span>
                {c.sub && <span className="truncate text-xs text-muted">{c.sub}</span>}
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </div>
  );
}
