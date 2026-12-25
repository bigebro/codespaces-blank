import assert from "node:assert/strict";
import {
  describeProposal,
  parseProposalCard,
  splitProposalSegments,
  decisionResultText,
  UNREADABLE_TEXT,
  UNKNOWN_TYPE_TEXT,
} from "../src/features/ai-cfo/proposalCards";

const block = (obj: unknown) => `:::PROPOSAL_CARD\n${JSON.stringify(obj)}\n:::`;
const card = (obj: unknown) => {
  const parsed = parseProposalCard(JSON.stringify(obj));
  assert.ok(parsed, "card should parse");
  return parsed!;
};
const allText = (view: { title: string; lines: string[]; effect: string; doneText: string }) =>
  [view.title, ...view.lines, view.effect, view.doneText].join("\n");

// 1. Үнийн өөрчлөлт
const price = card({ type: "PROPOSAL", alertId: "a1", actionType: "UPDATE_MENU_PRICE", payload: { productName: "Латте", currentPrice: 8000, proposedPrice: 9000, reason: "Өртөг өссөн", marginImpact: "" } });
assert.equal(price.kind, "UPDATE_MENU_PRICE");
const priceView = describeProposal(price);
assert.equal(priceView.save, "alert");
assert.ok(priceView.lines.includes("Бүтээгдэхүүн: Латте"));
assert.ok(priceView.lines.includes("Одоогийн үнэ: 8,000₮"));
assert.ok(priceView.lines.includes("Шинэ үнэ: 9,000₮"));
assert.match(priceView.effect, /9,000₮/);

// alertId байхгүй хуучин үнийн санал: апп дахь шууд хадгалалт
assert.equal(describeProposal(card({ actionType: "UPDATE_MENU_PRICE", payload: { productName: "Латте", proposedPrice: 9000 } })).save, "price");
assert.equal(describeProposal(card({ actionType: "UPDATE_MENU_PRICE", payload: { productName: "Латте" } })).save, null);

// 2. Ажилтны даалгавар
const task = card({ alertId: "a2", actionType: "CREATE_STAFF_TASK", payload: { role: "Бариста", taskName: "Сүүг дахин тоолох", reason: "Зөрүү" } });
const taskView = describeProposal(task);
assert.equal(taskView.save, "alert");
assert.ok(taskView.lines.includes("Даалгавар: Сүүг дахин тоолох"));
assert.ok(taskView.lines.includes("Хэнд: Бариста"));
assert.ok(taskView.lines.includes("Оноо: 10"));
assert.equal(describeProposal(card({ actionType: "CREATE_STAFF_TASK", payload: { taskName: "Тоолох" } })).save, "task");

// 3. Бизнесийн дүрэм
const rule = card({ alertId: "a3", actionType: "SAVE_BUSINESS_RULE", payload: { topic: "Сүү", fact: "Сүүг өдөр бүр тоолно" } });
const ruleView = describeProposal(rule);
assert.equal(rule.kind, "SAVE_BUSINESS_RULE");
assert.equal(ruleView.save, "alert");
assert.ok(ruleView.lines.includes("Сэдэв: Сүү"));
assert.ok(ruleView.lines.includes("Дүрэм: Сүүг өдөр бүр тоолно"));
assert.match(ruleView.effect, /хадгалагдаж/);
// alertId байхгүй бол хадгалах замгүй: мэдээлэл, товчгүй
const ruleNoAlert = describeProposal(card({ actionType: "SAVE_BUSINESS_RULE", payload: { topic: "Сүү", fact: "x" } }));
assert.equal(ruleNoAlert.save, null);
assert.match(ruleNoAlert.effect, /батлах боломжгүй/);

// 4. Бизнесийн сургамж
const lesson = card({ alertId: "a4", actionType: "RECORD_BUSINESS_LESSON", payload: { situation: "Бороотой өдөр", actionTaken: "Цөөн бэлдсэн", outcome: "Дууссан", lesson: "Бороонд хүйтэн ундаа бага", confidence: 0.7 } });
const lessonView = describeProposal(lesson);
assert.equal(lesson.kind, "RECORD_BUSINESS_LESSON");
assert.equal(lessonView.save, "alert");
assert.ok(lessonView.lines.includes("Нөхцөл байдал: Бороотой өдөр"));
assert.ok(lessonView.lines.includes("Сургамж: Бороонд хүйтэн ундаа бага"));
assert.ok(lessonView.lines.includes("Итгэлцэл: 0.7"));
assert.equal(describeProposal(card({ actionType: "RECORD_BUSINESS_LESSON", payload: { situation: "x" } })).save, null);

// 5. Ээлжийн ноорог
const shift = card({ alertId: "a5", actionType: "SHIFT_PLAN", payload: { isDraft: true, weekRevenue: 3000000, laborBudget: 840000, estimatedLaborCost: 500000, schedule: [
  { date: "2026-12-28", forecastRevenue: 400000, shifts: [{ name: "Болд", startHour: 9, hours: 8, estimatedCost: 52000 }, { name: "Сараа", startHour: 9, hours: 6 }] },
  { date: "2026-12-29", forecastRevenue: 0, shifts: [] },
] } });
const shiftView = describeProposal(shift);
assert.equal(shift.kind, "SHIFT_PLAN");
assert.equal(shiftView.save, "alert");
assert.ok(shiftView.lines.includes("Долоо хоногийн таамаг орлого: 3,000,000₮"));
assert.ok(shiftView.lines.includes("12.28 (Даваа): Болд 09:00-с 8 цаг, Сараа 09:00-с 6 цаг"), shiftView.lines.join(" | "));
assert.ok(shiftView.lines.includes("12.29 (Мягмар): ажилтан алга"));
assert.match(shiftView.effect, /ээлж үүсэхгүй/);
assert.equal(describeProposal(card({ actionType: "SHIFT_PLAN", payload: {} })).save, null);

// 6. Худалдан авалт
const order = card({ alertId: "a6", actionType: "PURCHASE_ORDER", payload: { supplier: { id: "s1", name: "Сүү ХХК" }, lines: [
  { ingredientId: "i1", name: "Сүү", unit: "л", quantity: 10, unitPrice: 4500, lineCost: 45000 },
  { ingredientId: "i2", name: "Кофе", unit: "кг", quantity: 2.5, unitPrice: 60000, lineCost: 150000 },
], totalCost: 195000 } });
const orderView = describeProposal(order);
assert.equal(order.kind, "PURCHASE_ORDER");
assert.equal(orderView.save, "alert");
assert.ok(orderView.lines.includes("Нийлүүлэгч: Сүү ХХК"));
assert.ok(orderView.lines.includes("1. Сүү: 10 л × 4,500₮ = 45,000₮"), orderView.lines.join(" | "));
assert.ok(orderView.lines.includes("2. Кофе: 2.5 кг × 60,000₮ = 150,000₮"));
assert.ok(orderView.lines.includes("Нийт: 195,000₮"));
assert.match(orderView.effect, /захиалга үүснэ/);
assert.ok(describeProposal(card({ alertId: "a7", actionType: "PURCHASE_ORDER", payload: { supplier: null, lines: [], totalCost: 0 } })).lines.includes("Нийлүүлэгч: сонгоогүй"));
assert.equal(describeProposal(card({ actionType: "PURCHASE_ORDER", payload: {} })).save, null);

// 7. Танигдахгүй төрөл: энгийн текст, JSON биш, товчгүй
const unknown = card({ alertId: "a8", actionType: "DELETE_EVERYTHING", payload: { secret: "x", nested: { a: 1 } } });
assert.equal(unknown.kind, "unknown");
const unknownView = describeProposal(unknown);
assert.equal(unknownView.save, null);
assert.deepEqual(unknownView.lines, [UNKNOWN_TYPE_TEXT]);
assert.doesNotMatch(allText(unknownView), /[{}\[\]"]|secret|DELETE_EVERYTHING/);
assert.equal(card({ payload: {} }).kind, "unknown");

// 8. Тодорхойгүй утга нь —
const missing = describeProposal(card({ alertId: "a9", actionType: "UPDATE_MENU_PRICE", payload: { proposedPrice: "abc" } }));
assert.ok(missing.lines.includes("Бүтээгдэхүүн: —"));
assert.ok(missing.lines.includes("Одоогийн үнэ: —"));
assert.ok(missing.lines.includes("Шинэ үнэ: —"));
const missingLesson = describeProposal(card({ alertId: "a10", actionType: "RECORD_BUSINESS_LESSON", payload: {} }));
assert.ok(missingLesson.lines.includes("Сургамж: —"));
for (const view of [priceView, taskView, ruleView, lessonView, shiftView, orderView, unknownView, missing, missingLesson]) {
  assert.doesNotMatch(allText(view), /undefined|null|NaN|\p{Extended_Pictographic}/u, allText(view));
}

// 9. Эвдэрсэн JSON
assert.equal(parseProposalCard("{not json"), null);
assert.equal(parseProposalCard("[1,2]"), null);

// 10. Мессежийг хуваах
const message = `Эхний текст\n\n${block({ alertId: "a1", actionType: "SAVE_BUSINESS_RULE", payload: { topic: "t", fact: "f" } })}\n\nДунд\n\n${block({ alertId: "a2", actionType: "PURCHASE_ORDER", payload: {} })}`;
const segments = splitProposalSegments(message);
assert.deepEqual(segments.map((s) => (s.type === "card" ? s.card.kind : "text")), ["text", "SAVE_BUSINESS_RULE", "text", "PURCHASE_ORDER"]);
assert.match((segments[0] as { text: string }).text, /Эхний текст/);

const broken = splitProposalSegments(`Өмнө\n:::PROPOSAL_CARD\n{"actionType":\n:::\nДараа`);
assert.deepEqual(broken.map((s) => s.type), ["text", "text", "text"]);
assert.equal((broken[1] as { text: string }).text, UNREADABLE_TEXT);
assert.match((broken[2] as { text: string }).text, /Дараа/);

const dangling = splitProposalSegments(`Текст\n:::PROPOSAL_CARD\n{"actionType":"SHIFT_PLAN","payl`);
assert.equal(dangling.length, 1);
assert.match((dangling[0] as { text: string }).text, new RegExp(UNREADABLE_TEXT));
assert.doesNotMatch((dangling[0] as { text: string }).text, /SHIFT_PLAN|\{/);

const plain = splitProposalSegments("Зүгээр хариулт");
assert.deepEqual(plain, [{ type: "text", text: "Зүгээр хариулт" }]);

// 11. Шийдвэрийн хариу
assert.equal(decisionResultText("approved", "Болсон"), "Болсон");
assert.match(decisionResultText("rejected", "Болсон"), /татгалзсан/);
assert.doesNotMatch(decisionResultText("weird_status", "Болсон"), /weird_status/);

console.log("ai proposal checks passed");
