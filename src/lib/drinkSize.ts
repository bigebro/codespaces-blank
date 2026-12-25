
// Ундааны хэмжээ (S/M/L, ml, oz) өөр нэрсийг жор, хэрэглээ, хадгалсан холбоосоор хооронд нь холбохгүй байх туслах функцууд.

// autoReconcile.ts-ийн sanitizeName-тэй ижил (тойрог импортоос сэргийлж энд хуулав).
function sanitizeName(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/[«»"'\(\)\[\]\/\\#\.,\+&]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

type SizeInfo = { size: string | null; volumeMl: number | null; weightG: number | null };
type Token = { text: string; bracketed: boolean; afterApostrophe: boolean; beforeApostrophe: boolean; start: number; end: number };

// Бүтэн үгээр бичсэн хэмжээ: хаана ч байсан хэмжээ гэж үзнэ.
const SIZE_WORDS: Record<string, string> = {
  sm: "s", small: "s", jijig: "s", "жижиг": "s", "жижигхэн": "s",
  med: "m", medium: "m", dund: "m", "дунд": "m",
  lg: "l", large: "l", tom: "l", "том": "l",
  xl: "xl", "хл": "xl", extralarge: "xl",
};

// Ганц үсэг: зөвхөн тодорхой байрлалд хэмжээ гэж үзнэ (доорх singleLetterIsSize).
const SIZE_LETTERS: Record<string, string> = {
  s: "s", "с": "s",
  m: "m", "м": "m",
  l: "l", "л": "l",
};

// Хэмжээний үсгийн ард ирж болох нэмэлт үгс ("Latte L iced").
const TRAILING_MODIFIERS = new Set([
  "iced", "ice", "hot", "cold", "мөстэй", "халуун", "хүйтэн", "sale", "хямдрал", "discount",
]);

// Хэмжээ биш, нэрний хэсэг болдог хослолууд: "Том Ям" (Tom Yum шөл), "Medium Rare/Well" (стейкийн болц).
const NOT_SIZE_FOLLOWERS: Record<string, Set<string>> = {
  "том": new Set(["ям", "йам", "юм", "яам"]),
  tom: new Set(["yam", "yum"]),
  medium: new Set(["rare", "well"]),
  med: new Set(["rare", "well"]),
};

const VITAMIN_WORDS = new Set(["витамин", "vitamin", "vit"]);

const UNIT_ML: Record<string, number> = {
  ml: 1, "мл": 1,
  l: 1000, "л": 1000, ltr: 1000, litre: 1000, liter: 1000, "литр": 1000,
  oz: 29.5735,
};
const UNITS = new Set(Object.keys(UNIT_ML));

// Жингийн нэгж: зөвхөн тооны ард тусдаа бүтэн нэгж байвал (үгэн доторх "г" жин биш).
const UNIT_G: Record<string, number> = {
  g: 1, gr: 1, gram: 1, grams: 1, "г": 1, "гр": 1, "грамм": 1,
  kg: 1000, "кг": 1000,
};

const TOKEN_RE = /\d+(?:[.,]\d+)?|\p{L}+|[()\[\]'’`]/gu;

function tokenize(name: string): Token[] {
  const text = String(name || "").toLowerCase().replace(/\u00a0/g, " ");
  const tokens: Token[] = [];
  let depth = 0;
  let prevRaw = "";
  let prevEnd = -1;
  for (const m of text.matchAll(TOKEN_RE)) {
    const t = m[0];
    const start = m.index ?? 0;
    if (t === "(" || t === "[") { depth++; prevRaw = t; prevEnd = start + 1; continue; }
    if (t === ")" || t === "]") { depth = Math.max(0, depth - 1); prevRaw = t; prevEnd = start + 1; continue; }
    if (t === "'" || t === "’" || t === "`") {
      const last = tokens[tokens.length - 1];
      if (last && prevEnd === start) last.beforeApostrophe = true;
      prevRaw = t;
      prevEnd = start + 1;
      continue;
    }
    const afterApostrophe = (prevRaw === "'" || prevRaw === "’" || prevRaw === "`") && prevEnd === start;
    tokens.push({ text: t, bracketed: depth > 0, afterApostrophe, beforeApostrophe: false, start, end: start + t.length });
    prevRaw = t;
    prevEnd = start + t.length;
  }
  return tokens;
}

const isNumber = (t: string) => /^\d/.test(t);
const toNumber = (t: string) => parseFloat(t.replace(",", "."));

function sizeInfo(name: string): SizeInfo {
  const text = String(name || "").toLowerCase().replace(/\u00a0/g, " ");
  const tokens = tokenize(name);
  const n = tokens.length;
  const volumeAt = new Set<number>();
  let volumeMl: number | null = null;

  // 1. Тоо + нэгж (350ml, 0,35 л, 12 oz).
  for (let i = 0; i < n - 1; i++) {
    if (!isNumber(tokens[i].text) || !UNITS.has(tokens[i + 1].text) || isNumber(tokens[i + 1].text)) continue;
    // "350 ml" эсвэл "350ml"; нэгж нь өмнөх үгтэй наалдсан бол ("latte ml") тоо биш.
    const value = toNumber(tokens[i].text) * UNIT_ML[tokens[i + 1].text];
    if (Number.isFinite(value) && value > 0) {
      volumeMl = value;
      volumeAt.add(i);
      volumeAt.add(i + 1);
    }
  }

  // 2. Нэгжгүй, мл-ийн хэмжээ шиг тоо (100–1000): ард нь зөвхөн хэмжээний үсэг/нэмэлт үг байвал ("Latte 350", "Latte 350 L").
  if (volumeMl === null) {
    for (let i = n - 1; i >= 0; i--) {
      const t = tokens[i].text;
      if (!isNumber(t)) continue;
      const value = toNumber(t);
      const rest = tokens.slice(i + 1).map((x) => x.text);
      const restOk = rest.every((w) => SIZE_LETTERS[w] || SIZE_WORDS[w] || w === "big" || TRAILING_MODIFIERS.has(w));
      if (Number.isInteger(value) && value >= 100 && value <= 1000 && restOk && i > 0) {
        volumeMl = value;
        volumeAt.add(i);
      }
      break;
    }
  }

  const nextToVolume = (i: number) => volumeAt.has(i - 1) || volumeAt.has(i + 1);
  const onlyModifiersAfter = (i: number) => tokens.slice(i + 1).every((x) => TRAILING_MODIFIERS.has(x.text));

  let size: string | null = null;
  for (let i = 0; i < n; i++) {
    const tok = tokens[i];
    if (volumeAt.has(i)) continue;
    const w = tok.text;
    const followers = NOT_SIZE_FOLLOWERS[w];
    const partOfName = !!followers && i + 1 < n && followers.has(tokens[i + 1].text);
    let mapped: string | undefined = partOfName ? undefined : SIZE_WORDS[w];
    if (!mapped && w === "big" && i === n - 1) mapped = "l";
    if (!mapped && SIZE_LETTERS[w]) {
      const prev = i > 0 ? tokens[i - 1].text : "";
      const blocked = tok.afterApostrophe || tok.beforeApostrophe || VITAMIN_WORDS.has(prev);
      const placed =
        tok.bracketed ||
        nextToVolume(i) ||
        (i === n - 1) ||
        (i > 0 && onlyModifiersAfter(i)) ||
        (i === 0 && n > 1);
      if (!blocked && placed && n > 1) {
        // "M&M" гэх мэт: ижил ганц үсэг давхардвал хэмжээ биш.
        if (!tokens.some((o, j) => j !== i && o.text === w)) mapped = SIZE_LETTERS[w];
      }
    }
    if (mapped) size = mapped;
  }
  if (size === null && tokens.some((t, i) => t.text === "extra" && tokens[i + 1]?.text === "large")) size = "xl";

  // Жин (500g, 500 гр, 0,5 кг): тоо ба нэгжийн хооронд зөвхөн зай байж болно ("25%" гэх мэт нь жин биш).
  let weightG: number | null = null;
  for (let i = 0; i < n - 1; i++) {
    const unit = UNIT_G[tokens[i + 1].text];
    if (!isNumber(tokens[i].text) || unit === undefined) continue;
    if (!/^\s*$/.test(text.slice(tokens[i].end, tokens[i + 1].start))) continue;
    const value = toNumber(tokens[i].text) * unit;
    if (Number.isFinite(value) && value > 0) weightG = value;
  }
  return { size, volumeMl, weightG };
}

function isSized(info: SizeInfo) {
  return info.size !== null || info.volumeMl !== null;
}

function sameVolume(a: number, b: number) {
  return Math.abs(a - b) <= Math.max(1, 0.01 * Math.max(a, b));
}

/** Хоёр нэр хоёулаа жинтэй бөгөөд жин нь өөр бол өөр хэмжээ. Зөвхөн нэг нь жинтэй бол өнөөгийн зан төлөв хэвээр. */
function weightsDiffer(x: SizeInfo, y: SizeInfo) {
  if (x.weightG === null || y.weightG === null) return false;
  return Math.abs(x.weightG - y.weightG) > Math.max(0.5, 0.01 * Math.max(x.weightG, y.weightG));
}

/** Хоёр нэр ижил хэмжээтэй (эсвэл хоёулаа хэмжээгүй) эсэх. Жорын fuzzy тааралтад хэрэглэнэ. */
export function sameDrinkSize(a: string, b: string): boolean {
  const x = sizeInfo(a);
  const y = sizeInfo(b);
  if (weightsDiffer(x, y)) return false;
  if (!isSized(x) && !isSized(y)) return true;
  if (isSized(x) !== isSized(y)) return false;
  if (x.size !== null && y.size !== null && x.size !== y.size) return false;
  if (x.volumeMl !== null && y.volumeMl !== null && !sameVolume(x.volumeMl, y.volumeMl)) return false;
  const letterAgrees = x.size !== null && y.size !== null;
  const volumeAgrees = x.volumeMl !== null && y.volumeMl !== null;
  // Нэг нь үсгээр (L), нөгөө нь эзлэхүүнээр (350ml): ижил эсэхийг мэдэхгүй тул холбохгүй.
  return letterAgrees || volumeAgrees;
}

/** Хадгалсан холбоос (learned_menus) нэг хэмжээг өөр хэмжээ рүү илгээж байгаа эсэх. Хэмжээтэйг хэмжээгүй цэстэй холбохыг зөвшөөрнө. */
export function aliasCrossesSizes(posName: string, officialName: string): boolean {
  const x = sizeInfo(posName);
  const y = sizeInfo(officialName);
  if (weightsDiffer(x, y)) return true;
  if (!isSized(x) || !isSized(y)) return false;
  return !sameDrinkSize(posName, officialName);
}

export const RECIPE_MATCH_MIN = 0.8;

/**
 * Нэрэнд тохирох нэрсийн жагсаалтаас сонгоно: эхлээд яг ижил (цэвэрлэсэн) нэр, дараа нь 0.8-аас дээш
 * оноотой эхний нэр. Оноо (calculateMatchScore) нь өөр хэмжээтэй нэрэнд 0 буцаадаг. Олдохгүй бол undefined.
 */
export function findRecipeNameMatch(
  name: string,
  candidates: Iterable<string>,
  score: (a: string, b: string) => number,
): string | undefined {
  const list = Array.from(candidates);
  const raw = String(name || "").trim().toLowerCase();
  const clean = sanitizeName(name);
  const exact = list.find((c) => String(c || "").trim().toLowerCase() === raw || (clean !== "" && sanitizeName(c) === clean));
  if (exact !== undefined) return exact;
  return list.find((c) => score(name, c) >= RECIPE_MATCH_MIN);
}
