/**
 * Tolkar en rad som "1,5h hmh design kontroll av filmer" till tid, kund, arbetstyp och kommentar.
 * Tid kan stå först eller sist. Därefter läses kund (kod eller namn), delprojekt, ärendenyckel och
 * arbetstyp i valfri ordning från början av raden – resten blir kommentaren. Är resten början på orden
 * i precis ett öppet ärendes titel hos kunden ("prova" → "Prova göra ankarlänkar") länkas ärendet i stället.
 * Länkas ett ärende – via nyckeln eller titeln – blir kommentaren alltid tom.
 */
export type QuickProject = {
  id: string;
  name: string;
  code: string | null;
  subprojects: { id: string; name: string }[];
  tasks: { id: string; key: string | null; title: string; done?: boolean }[];
};
export type QuickWorkType = { id: string; key: string; name: string };

export type QuickTime = {
  hours: number | null;
  projectId: string | null;
  subprojectId: string | null;
  taskId: string | null;
  workTypeId: string | null;
  comment: string;
};

const norm = (s: string) => s.trim().toLowerCase();

const HOUR_UNIT = "h|t|tim|timme|timmar|hr|hrs|hour|hours";
const MINUTE_UNIT = "m|min|mins|minut|minuter|minute|minutes";
const quarters = (h: number) => Number.isInteger(Math.round(h * 4 * 1000) / 1000);

/** "1,5" "1.5h" "2t" "1:30" "45m" "45min" "30 minuter" → timmar. Ett naket tal räknas bara som tid om det står först eller sist. */
export function quickHours(token: string, bare = true): number | null {
  const t = norm(token).replace(",", ".");
  const clock = t.match(/^(\d{1,2}):(\d{2})$/);
  if (clock) return Number(clock[2]) < 60 ? Number(clock[1]) + Number(clock[2]) / 60 : null;
  const minutes = t.match(new RegExp(`^(\\d+)(${MINUTE_UNIT})$`));
  if (minutes) return Number(minutes[1]) / 60;
  const withUnit = t.match(new RegExp(`^(\\d+\\.?\\d*|\\.\\d+)(${HOUR_UNIT})$`));
  if (withUnit) return Number(withUnit[1]);
  return bare && /^(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : null;
}

/** Exakt träff går före unik början på namnet (minst tre tecken). */
function pick<T>(items: T[], text: string, names: (item: T) => (string | null)[]): T | null {
  const q = norm(text);
  if (!q) return null;
  const exact = items.filter((it) => names(it).some((n) => n != null && norm(n) === q));
  if (exact.length === 1) return exact[0];
  if (exact.length > 1 || q.length < 3) return null;
  const starts = items.filter((it) => names(it).some((n) => n != null && norm(n).startsWith(q)));
  return starts.length === 1 ? starts[0] : null;
}

const initials = (name: string) =>
  name
    .split(/[\s\-–/&]+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("");

export function parseQuickTime(
  text: string,
  projects: QuickProject[],
  workTypes: QuickWorkType[],
  /** `projectId` = kunden är redan vald (då letas ärende och delprojekt hos den). `skipHours` = tiden är redan vald, så tal i texten hör till kommentaren. */
  fixed: { projectId?: string; skipHours?: boolean } = {},
): QuickTime {
  const out: QuickTime = { hours: null, projectId: null, subprojectId: null, taskId: null, workTypeId: null, comment: "" };
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return out;

  // Tid: först eller sist ("1,5h hmh …" eller "hmh … 1,5h"), även "1,5 h" med mellanslag
  const unit = new RegExp(`^(${HOUR_UNIT}|${MINUTE_UNIT})$`, "i");
  const hourForm = new RegExp(`^(\\d+\\.?\\d*|\\.\\d+)(${HOUR_UNIT})$`, "i");
  const takeStart = () => {
    let used = 0;
    let h: number | null = null;
    if (tokens.length > 1 && unit.test(tokens[1])) {
      h = quickHours(tokens[0] + tokens[1]);
      if (h != null) used = 2;
    }
    if (h == null) {
      h = quickHours(tokens[0]);
      if (h != null) used = 1;
    }
    if (h == null) return;
    // "1h 30m" och "1 h 30 min": minuterna efter timmarna hör till tiden
    const wasHours = hourForm.test(tokens.slice(0, used).join("").replace(",", "."));
    const [a, b] = [tokens[used], tokens[used + 1]];
    const minuteForm = new RegExp(`^\\d+(${MINUTE_UNIT})$`, "i");
    if (wasHours && a && minuteForm.test(a)) {
      h += quickHours(a)!;
      used += 1;
    } else if (wasHours && a && b && /^\d+$/.test(a) && new RegExp(`^(${MINUTE_UNIT})$`, "i").test(b)) {
      h += Number(a) / 60;
      used += 2;
    }
    out.hours = h;
    tokens.splice(0, used);
  };
  // Sist i raden måste tiden verkligen se ut som tid, annars äts slutet av kommentaren upp:
  // "bugg 42", "version 2.0", "möte kl 13:30" och "bytte 5 m" är inte tid. Jämna kvartar med enhet
  // ("2h", "45m", "2 tim"), klockform ("1:30") eller decimalkomma ("1,5") räknas.
  const takeEnd = () => {
    if (out.hours != null || !tokens.length) return;
    const i = tokens.length - 1;
    const ok = (h: number | null): h is number => h != null && h > 0 && h <= 24 && quarters(h);
    if (tokens.length > 1 && unit.test(tokens[i])) {
      const h = /^\d+([.,]\d+)?$/.test(tokens[i - 1]) ? quickHours(tokens[i - 1] + tokens[i]) : null;
      if (ok(h)) return void ((out.hours = h), tokens.splice(i - 1, 2));
      return;
    }
    const bare = /^\d+,\d+$/.test(tokens[i]);
    const clock = tokens[i].includes(":");
    if (clock && /^kl\.?$/i.test(tokens[i - 1] ?? "")) return;
    const h = quickHours(tokens[i], bare);
    if (ok(h)) {
      out.hours = h;
      tokens.splice(i, 1);
    }
  };
  if (!fixed.skipHours) {
    takeStart();
    takeEnd();
  }

  // Vald kund gäller: skrivs en kund ändå i texten läses den bort, men byter inte kund
  const chosen = (fixed.projectId && projects.find((p) => p.id === fixed.projectId)) || null;
  let project: QuickProject | null = chosen;
  let customerRead = false;
  // Läs från början så länge orden går att känna igen
  for (let guard = 0; guard < 8 && tokens.length; guard++) {
    const head = tokens[0];

    // Ärendenyckel (HMH-12) ger både kund och ärende
    if (!out.taskId && /^[a-zåäö0-9]+-\d+$/i.test(head)) {
      const hit = projects.flatMap((p) => p.tasks.map((t) => ({ p, t }))).find(({ t }) => t.key != null && norm(t.key) === norm(head));
      if (hit && (!project || project.id === hit.p.id)) {
        project = hit.p;
        customerRead = true;
        out.taskId = hit.t.id;
        tokens.shift();
        continue;
      }
    }

    // Arbetstyp som stämmer exakt går före kundens initialer ("pm" = projektledning, inte "Projekt Måne")
    if (!out.workTypeId) {
      const exact = workTypes.filter((w) => norm(w.key) === norm(head) || norm(w.name) === norm(head));
      if (exact.length === 1 && !pick(projects, head, (p) => [p.code, p.name])) {
        out.workTypeId = exact[0].id;
        tokens.shift();
        continue;
      }
    }

    // Kund: upp till tre ord ("odd hill"), kod, namn eller initialer
    if (!customerRead) {
      let found = false;
      for (let n = Math.min(3, tokens.length); n >= 1 && !found; n--) {
        const phrase = tokens.slice(0, n).join(" ");
        const hit =
          pick(projects, phrase, (p) => [p.code, p.name]) ??
          (n === 1 && phrase.length >= 2 ? pick(projects, phrase, (p) => [initials(p.name)]) : null);
        if (hit) {
          project = chosen ?? hit;
          customerRead = true;
          tokens.splice(0, n);
          found = true;
        }
      }
      if (found) continue;
    }

    // Delprojekt hos vald kund
    if (project && !out.subprojectId && project.subprojects.length > 1) {
      let found = false;
      for (let n = Math.min(3, tokens.length); n >= 1 && !found; n--) {
        const hit = pick(project.subprojects, tokens.slice(0, n).join(" "), (s) => [s.name]);
        if (hit) {
          out.subprojectId = hit.id;
          tokens.splice(0, n);
          found = true;
        }
      }
      if (found) continue;
    }

    if (!out.workTypeId) {
      const hit = pick(workTypes, head, (w) => [w.key, w.name]);
      if (hit) {
        out.workTypeId = hit.id;
        tokens.shift();
        continue;
      }
    }
    break;
  }

  if (project) {
    out.projectId = project.id;
    if (!out.subprojectId && project.subprojects.length === 1) out.subprojectId = project.subprojects[0].id;
  }
  // Ett länkat ärende (via nyckeln, t.ex. HMH-12) säger redan vad tiden gäller: då blir kommentaren tom
  out.comment = out.taskId ? "" : tokens.join(" ");

  // Resten känns igen som ett ärende hos kunden: varje ord är början på ett ord i titeln, och bara
  // ett öppet ärende stämmer. Då länkas ärendet och texten behövs inte som kommentar.
  if (project && !out.taskId && tokens.length && tokens.join("").length >= 3) {
    const words = (title: string) => norm(title).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const hits = project.tasks.filter((t) => {
      if (t.done) return false;
      const title = words(t.title);
      return tokens.every((token) => title.some((w) => w.startsWith(norm(token))));
    });
    if (hits.length === 1) {
      out.taskId = hits[0].id;
      out.comment = "";
    }
  }
  return out;
}

/** Räcker det som tolkats för att spara direkt? */
export function quickTimeComplete(q: QuickTime, projects: QuickProject[]) {
  const project = projects.find((p) => p.id === q.projectId);
  if (!project || q.hours == null || q.hours <= 0 || q.hours > 24) return false;
  if (!quarters(q.hours)) return false;
  if (project.subprojects.length > 0 && !q.subprojectId) return false;
  return Boolean(q.taskId || q.comment.trim());
}
