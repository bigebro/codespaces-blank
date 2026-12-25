// src/features/ai-cfo/proposalCards.ts
// AI-ийн саналын картуудыг уншиж, юу хадгалагдахыг энгийн монголоор харуулах хэсэг.

export const PROPOSAL_KINDS = [
  "UPDATE_MENU_PRICE",
  "CREATE_STAFF_TASK",
  "SAVE_BUSINESS_RULE",
  "RECORD_BUSINESS_LESSON",
  "SHIFT_PLAN",
  "PURCHASE_ORDER",
] as const;

export type ProposalKind = (typeof PROPOSAL_KINDS)[number];

export type ProposalCard = {
  kind: ProposalKind | "unknown";
  actionType: string;
  alertId: string | null;
  payload: Record<string, unknown>;
};

export type ProposalSegment =
  | { type: "text"; text: string }
  | { type: "card"; card: ProposalCard };

export type ProposalView = {
  title: string;
  lines: string[];
  /** Батлахад юу болохыг хэлэх мөр. Хадгалах замгүй бол мэдээллийн мөр. */
  effect: string;
  /** Аль замаар хадгалах вэ. null бол батлах товчгүй, зөвхөн мэдээлэл. */
  save: "alert" | "price" | "task" | null;
  doneText: string;
};

export const UNKNOWN = "—";
export const UNREADABLE_TEXT = "AI-ийн саналыг уншиж чадсангүй. Дахин асууна уу.";
export const UNKNOWN_TYPE_TEXT = "AI танигдахгүй төрлийн санал илгээсэн тул энд харуулах боломжгүй. Юу ч хадгалагдаагүй.";

const TITLES: Record<ProposalKind, string> = {
  UPDATE_MENU_PRICE: "Үнийн өөрчлөлтийн санал",
  CREATE_STAFF_TASK: "Шинэ даалгаврын санал",
  SAVE_BUSINESS_RULE: "Бизнесийн дүрмийн санал",
  RECORD_BUSINESS_LESSON: "Бизнесийн сургамжийн санал",
  SHIFT_PLAN: "Ээлжийн ноорог санал",
  PURCHASE_ORDER: "Худалдан авалтын санал",
};

const WEEKDAYS = ["Ням", "Даваа", "Мягмар", "Лхагва", "Пүрэв", "Баасан", "Бямба"];

const EMOJI = /[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu;

function clean(value: unknown): string | null {
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : null;
  if (typeof value !== "string") return null;
  const text = value.replace(EMOJI, "").trim();
  return text ? text : null;
}

export function textOrDash(value: unknown): string {
  return clean(value) ?? UNKNOWN;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function money(value: unknown): string {
  const n = toNumber(value);
  return n === null ? UNKNOWN : `${Math.round(n).toLocaleString("en-US")}₮`;
}

function qty(value: unknown): string {
  const n = toNumber(value);
  return n === null ? UNKNOWN : n.toLocaleString("en-US", { maximumFractionDigits: 3 });
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function isKind(value: string): value is ProposalKind {
  return (PROPOSAL_KINDS as readonly string[]).includes(value);
}

/** Нэг :::PROPOSAL_CARD::: блокийн агуулгыг уншина. Эвдэрсэн JSON бол null. */
export function parseProposalCard(raw: string): ProposalCard | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  const actionType = typeof obj.actionType === "string" ? obj.actionType : "";
  const alertId = typeof obj.alertId === "string" && obj.alertId.trim() ? obj.alertId.trim() : null;
  return {
    kind: isKind(actionType) ? actionType : "unknown",
    actionType,
    alertId,
    payload: asRecord(obj.payload),
  };
}

const OPEN = ":::PROPOSAL_CARD";
const CLOSE = "\n:::";

/** Мессежийг текст болон саналын картуудад хуваана. Хаагдаагүй блок (урсгал дуусаагүй) текстийг нуухгүй. */
export function splitProposalSegments(text: string): ProposalSegment[] {
  const segments: ProposalSegment[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const start = text.indexOf(OPEN, cursor);
    if (start === -1) break;
    const bodyStart = start + OPEN.length;
    const end = text.indexOf(CLOSE, bodyStart);
    if (end === -1) break;
    if (start > cursor) segments.push({ type: "text", text: text.slice(cursor, start) });
    const raw = text.slice(bodyStart, end).trim();
    const card = parseProposalCard(raw);
    if (card) segments.push({ type: "card", card });
    else segments.push({ type: "text", text: UNREADABLE_TEXT });
    cursor = end + CLOSE.length;
  }
  if (cursor < text.length) {
    let rest = text.slice(cursor);
    const dangling = rest.indexOf(OPEN);
    if (dangling !== -1) {
      // Хаагдаагүй блок: JSON-ыг хэзээ ч түүхийгээр нь харуулахгүй.
      rest = rest.slice(0, dangling) + (dangling > 0 ? "\n" : "") + UNREADABLE_TEXT;
    }
    if (rest) segments.push({ type: "text", text: rest });
  }
  return segments;
}

function savePath(card: ProposalCard): ProposalView["save"] {
  if (card.kind === "unknown") return null;
  if (card.alertId) return "alert";
  if (card.kind === "UPDATE_MENU_PRICE") {
    return clean(card.payload.productName) && toNumber(card.payload.proposedPrice) !== null ? "price" : null;
  }
  if (card.kind === "CREATE_STAFF_TASK") return clean(card.payload.taskName) ? "task" : null;
  return null;
}

function dayLabel(value: unknown): string {
  const text = clean(value);
  if (!text) return UNKNOWN;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return text;
  const dow = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
  return `${Number(m[2])}.${Number(m[3])} (${WEEKDAYS[dow]})`;
}

function hourLabel(value: unknown): string {
  const n = toNumber(value);
  if (n === null) return UNKNOWN;
  return `${String(Math.floor(n)).padStart(2, "0")}:00`;
}

export function describeProposal(card: ProposalCard): ProposalView {
  const p = card.payload;
  const save = savePath(card);
  const lines: string[] = [];
  let effect = "";
  let doneText = "Зөвшөөрөгдлөө.";

  switch (card.kind) {
    case "UPDATE_MENU_PRICE": {
      lines.push(`Бүтээгдэхүүн: ${textOrDash(p.productName)}`);
      lines.push(`Одоогийн үнэ: ${money(p.currentPrice)}`);
      lines.push(`Шинэ үнэ: ${money(p.proposedPrice)}`);
      if (clean(p.marginImpact)) lines.push(`Ашгийн нөлөө: ${clean(p.marginImpact)}`);
      if (clean(p.reason)) lines.push(`Шалтгаан: ${clean(p.reason)}`);
      effect = `Батлавал «${textOrDash(p.productName)}»-ийн үнэ ${money(p.proposedPrice)} болно.`;
      doneText = `Зөвшөөрөгдлөө: «${textOrDash(p.productName)}»-ийн үнэ ${money(p.proposedPrice)} боллоо.`;
      break;
    }
    case "CREATE_STAFF_TASK": {
      lines.push(`Даалгавар: ${textOrDash(p.taskName)}`);
      lines.push(`Хэнд: ${textOrDash(p.role)}`);
      lines.push(`Оноо: ${toNumber(p.weight) === null ? "10" : qty(p.weight)}`);
      if (clean(p.reason)) lines.push(`Шалтгаан: ${clean(p.reason)}`);
      effect = `Батлавал «${textOrDash(p.taskName)}» даалгавар ажилтны жагсаалтад нэмэгдэнэ.`;
      doneText = `Зөвшөөрөгдлөө: «${textOrDash(p.taskName)}» даалгавар үүслээ.`;
      break;
    }
    case "SAVE_BUSINESS_RULE": {
      lines.push(`Сэдэв: ${textOrDash(p.topic)}`);
      lines.push(`Дүрэм: ${textOrDash(p.fact)}`);
      effect = "Батлавал энэ дүрэм бизнесийн санах ойд хадгалагдаж, AI дараа нь ашиглана.";
      doneText = "Зөвшөөрөгдлөө: дүрэм хадгалагдлаа.";
      break;
    }
    case "RECORD_BUSINESS_LESSON": {
      lines.push(`Нөхцөл байдал: ${textOrDash(p.situation)}`);
      if (clean(p.actionTaken)) lines.push(`Хийсэн үйлдэл: ${clean(p.actionTaken)}`);
      if (clean(p.outcome)) lines.push(`Үр дүн: ${clean(p.outcome)}`);
      lines.push(`Сургамж: ${textOrDash(p.lesson)}`);
      if (clean(p.prediction)) lines.push(`Таамаг: ${clean(p.prediction)}`);
      if (toNumber(p.confidence) !== null) lines.push(`Итгэлцэл: ${qty(p.confidence)}`);
      effect = "Батлавал энэ сургамж бизнесийн санах ойд хадгалагдана.";
      doneText = "Зөвшөөрөгдлөө: сургамж хадгалагдлаа.";
      break;
    }
    case "SHIFT_PLAN": {
      lines.push(`Долоо хоногийн таамаг орлого: ${money(p.weekRevenue)}`);
      lines.push(`Хөдөлмөрийн төсөв: ${money(p.laborBudget)}`);
      lines.push(`Ноорог дахь хөдөлмөрийн зардал: ${money(p.estimatedLaborCost)}`);
      const schedule = Array.isArray(p.schedule) ? p.schedule : [];
      if (schedule.length === 0) lines.push(`Хуваарь: ${UNKNOWN}`);
      for (const rawDay of schedule) {
        const day = asRecord(rawDay);
        const shifts = Array.isArray(day.shifts) ? day.shifts : [];
        const people = shifts.map((rawShift) => {
          const s = asRecord(rawShift);
          const hours = toNumber(s.hours);
          return `${textOrDash(s.name)} ${hourLabel(s.startHour)}-с ${hours === null ? UNKNOWN : qty(hours)} цаг`;
        });
        lines.push(`${dayLabel(day.date)}: ${people.length ? people.join(", ") : "ажилтан алга"}`);
      }
      effect =
        "Энэ бол ноорог, бодит хуваарь биш. Батлахад ээлж үүсэхгүй, зөвхөн «Ээлжийн хуваарийн ноорог шалгах» даалгавар нэмэгдэнэ.";
      doneText = "Зөвшөөрөгдлөө: «Ээлжийн хуваарийн ноорог шалгах» даалгавар нэмэгдлээ. Ээлж үүсээгүй.";
      break;
    }
    case "PURCHASE_ORDER": {
      const supplier = asRecord(p.supplier);
      lines.push(`Нийлүүлэгч: ${clean(supplier.name) ?? (p.supplier ? UNKNOWN : "сонгоогүй")}`);
      const orderLines = Array.isArray(p.lines) ? p.lines : [];
      if (orderLines.length === 0) lines.push(`Бараа: ${UNKNOWN}`);
      orderLines.forEach((rawLine, i) => {
        const l = asRecord(rawLine);
        lines.push(
          `${i + 1}. ${textOrDash(l.name)}: ${qty(l.quantity)} ${clean(l.unit) ?? ""} × ${money(l.unitPrice)} = ${money(l.lineCost)}`.replace(/\s+/g, " "),
        );
      });
      lines.push(`Нийт: ${money(p.totalCost)}`);
      if (clean(p.note)) lines.push(`Тэмдэглэл: ${clean(p.note)}`);
      effect = "Батлавал энэ жагсаалтаар худалдан авалтын захиалга үүснэ. Нийлүүлэгч рүү автоматаар илгээгдэхгүй.";
      doneText = "Зөвшөөрөгдлөө: худалдан авалтын захиалга үүслээ.";
      break;
    }
    default: {
      lines.push(UNKNOWN_TYPE_TEXT);
      effect = "";
    }
  }

  if (card.kind !== "unknown" && save === null) {
    effect = "Энэ саналыг эндээс батлах боломжгүй. Юу ч хадгалагдаагүй.";
  }

  return {
    title: card.kind === "unknown" ? "AI-ийн санал" : TITLES[card.kind],
    lines,
    effect,
    save,
    doneText,
  };
}

/** Шийдвэрийн хариунаас картын төлөвийн бичвэр. */
export function decisionResultText(status: unknown, doneText: string): string {
  if (status === "approved") return doneText;
  if (status === "rejected") return "Энэ саналыг өмнө нь татгалзсан тул хадгалагдаагүй.";
  if (typeof status === "string" && status && status !== "pending") return "Энэ санал аль хэдийн шийдэгдсэн.";
  return doneText;
}
