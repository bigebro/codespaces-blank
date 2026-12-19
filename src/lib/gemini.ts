import { GoogleGenerativeAI, geminiApiKey, getGenAI } from "@/lib/ai/genai";
import { MODELS } from "@/lib/ai/models";
import { tabletSourceNote } from "@/lib/shiftCycle";

// =========================================================================
// 1. КИРИЛЛ ТООГ ЦИФР БОЛГОХ
// =========================================================================
const MN_NUMBERS = [
  { w: "нэг зуун", v: 100 },
  { w: "хоёр зуун", v: 200 },
  { w: "гурван зуун", v: 300 },
  { w: "арван есөн", v: 19 },
  { w: "арван ес", v: 19 },
  { w: "арван найман", v: 18 },
  { w: "арван найм", v: 18 },
  { w: "арван долоон", v: 17 },
  { w: "арван долоо", v: 17 },
  { w: "арван зургаан", v: 16 },
  { w: "арван зургаа", v: 16 },
  { w: "арван таван", v: 15 },
  { w: "арван тав", v: 15 },
  { w: "арван дөрвөн", v: 14 },
  { w: "арван дөрөв", v: 14 },
  { w: "арван гурван", v: 13 },
  { w: "арван гурав", v: 13 },
  { w: "арван хоёр", v: 12 },
  { w: "арван нэгэн", v: 11 },
  { w: "арван нэг", v: 11 },
  { w: "арван", v: 10 },
  { w: "арав", v: 10 },
  { w: "хорин", v: 20 },
  { w: "хорь", v: 20 },
  { w: "гучин", v: 30 },
  { w: "гуч", v: 30 },
  { w: "дөчин", v: 40 },
  { w: "дөч", v: 40 },
  { w: "тавин", v: 50 },
  { w: "тавь", v: 50 },
  { w: "жаран", v: 60 },
  { w: "жар", v: 60 },
  { w: "далан", v: 70 },
  { w: "дал", v: 70 },
  { w: "наян", v: 80 },
  { w: "ная", v: 80 },
  { w: "ерэн", v: 90 },
  { w: "ер", v: 90 },
  { w: "нэгэн", v: 1 },
  { w: "нэг", v: 1 },
  { w: "ганц", v: 1 },
  { w: "хоёр", v: 2 },
  { w: "гурав", v: 3 },
  { w: "дөрвөн", v: 4 },
  { w: "дөрөв", v: 4 },
  { w: "таван", v: 5 },
  { w: "тав", v: 5 },
  { w: "зургаан", v: 6 },
  { w: "зургаа", v: 6 },
  { w: "долоон", v: 7 },
  { w: "долоо", v: 7 },
  { w: "найман", v: 8 },
  { w: "найм", v: 8 },
  { w: "есөн", v: 9 },
  { w: "ес", v: 9 },
  { w: "хагас", v: 0.5 },
  { w: "тал", v: 0.5 },
];

// =========================================================================
// 2. ТАНЫ ЖАГСААЛТЫН БҮХ БАРАА БАГТСАН АВАРГА ТОЛЬ БИЧИГ (100% COMPLETE)
// =========================================================================
const EN_TO_MN_DICT: Record<string, string[]> = {
  // Товчлолууд
  syr: ["сироп", "шүүс", "бурам"],
  fr: ["жимс", "жимсний", "жимстэй"],
  cr: ["крем", "цөцгий", "хөөс"],
  bl: ["хар", "үхрийн нүд", "хөх"],
  veg: ["ногоо", "ургамлын"],
  vegg: ["ногоо", "хүнсний ногоо"],
  veggies: ["ногоо", "хүнсний ногоо"],
  c: ["цуу", "алимны цуу"],
  can: ["лаазтай", "нөөшилсөн", "лааз"],
  canned: ["лаазтай", "нөөшилсөн"],
  chick: ["тахиа", "тахианы"],
  pickl: ["дарсан", "даршилсан"],
  mascarp: ["маскарпоне"],
  boulillon: ["бульон", "шөл"],

  // Сүү, Өндөг, Цөцгий, Бяслаг
  milk: ["сүү", "сү", "милк"],
  egg: ["өндөг", "өндөгний"],
  eggs: ["өндөг", "өндөгний"],
  butter: ["масло", "цөцгийн тос"],
  cheese: ["бяслаг", "сыр", "чеддер", "зүссэн бяслаг"],
  cream: ["өрөм", "крем", "балун", "цөцгий", "вип", "зөөхий"],
  creamy: ["цөцгийтэй", "кремтэй"],
  sauer: ["зөөхий", "исгэлэн"],
  sour: ["зөөхий"],
  balloon: ["балун", "бөмбөлөг"],
  yogurt: ["тараг", "иогурт"],
  moloko: ["молоко", "өтгөрүүлсэн сүү"],
  whipped: ["хөөсрүүлсэн", "вип", "хутгасан"],

  // Кофе, Цай, Ундаанууд
  bean: ["үр", "үрэл", "кофе", "шош"],
  beans: ["үр", "үрэл", "кофе", "шош"],
  coffee: ["кофе", "эспрессо"],
  espresso: ["эспрессо", "кофе"],
  kick: ["кик", "хүчтэй кофе"],
  tea: ["цай", "байхуу", "хөндмөл", "ханд"],
  teas: ["цай", "цайнууд"],
  brew: ["ханд", "хандалсан", "чанасан"],
  matcha: ["матча", "ногоон цай"],
  chai: ["чай", "цай", "масала"],
  rooibos: ["ройбос", "улаан цай"],
  hibis: ["хибискус", "сарнай"],
  butterfl: ["эрвээхэй", "цэнхэр цай"],
  green: ["ногоон", "ногоон цай"],
  bulbous: ["булцуут", "ургамал"],
  water: ["ус", "цэвэр ус", "рашаан"],
  bonaque: ["ус", "бонакуа"],
  soda: ["сода", "хийжүүлсэн", "хийтэй"],
  cola: ["кола", "ундаа"],
  laaztai: ["лаазтай", "лааз"],
  craft: ["крафт"],
  soft: ["ундаа", "хийжүүлсэн"],
  drink: ["ундаа", "жүүс"],
  juice: ["шүүс", "жүүс", "цэвэр шүүс"],
  calpis: ["калпис"],
  tonic: ["тоник"],
  orice: ["орис", "будааны"],

  // Сироп, Чихэрлэг
  syrup: ["сироп", "шүүс", "бурам"],
  sugar: ["сахар", "элсэн чихэр"],
  sweetener: ["сахар орлуулагч", "чихэрлэг"],
  honey: ["зөгийн бал", "бал"],
  caramel: ["карамель", "чихэр"],
  vanilla: ["ваниль", "ваниллийн"],
  hazelnut: ["самар", "самрын", "хазелнат"],
  pistacchio: ["пистачио", "фисташка"],
  pistachio: ["пистачио", "фисташка"],
  cinnamon: ["шанц", "синнамон", "савхан шанц"],
  chocolate: ["шоколад", "шоко", "какао", "халуун шоколад"],
  choco: ["шоко", "шоколад"],
  cocoa: ["какао"],
  mocha: ["мока"],
  mint: ["гаа", "гааны", "минт"],
  curasao: ["кюрасао", "курасао"],
  grenade: ["анар", "гренадин"],

  // Мах, Уураг
  beef: ["үхэр", "үхрийн мах", "үхрийн"],
  pork: ["гахай", "гахайн мах"],
  chicken: ["тахиа", "тахианы мах", "цээж мах"],
  sheep: ["хонь", "хонины мах", "хонины"],
  lamb: ["хурга", "хурганы мах"],
  bacon: ["бекон", "гахайн мах"],
  salami: ["салями", "хиам", "зайдас"],
  patty: ["таташ", "махан таташ", "бургерын мах"],
  tuna: ["туна", "загас", "загасны мах"],
  ground: ["татсан", "татсан мах"],

  // Жимс
  apple: ["алим", "алимны"],
  banana: ["гадил", "банан"],
  lemon: ["нимбэг", "лимон", "нимбэгний"],
  orange: ["жүрж", "апельсин"],
  grapefruit: ["бэрсүүт жүрж", "грейпфрут"],
  kiwi: ["киви"],
  peach: ["тоор", "тоорын"],
  mango: ["манго", "мангоны"],
  passion: ["пашн", "маркуяа"],
  cherry: ["интоор", "интоорын"],
  berry: ["жимс", "жимсгэнэ"],
  strawberry: ["гүзээлзгэнэ", "гүзээлзгэний"],
  raspberry: ["бөөрөлзгөнө", "бөөрөлзгөний"],
  blueberry: ["нэрс", "нэрсний"],
  currant: ["үхрийн нүд", "үхрийн нүдний"],
  buckthorn: ["чацаргана", "чацарганы"],
  fruits: ["жимс", "жимснүүд"],
  wildberry: ["зэрлэг жимс", "ойн жимс"],
  sea: ["чацаргана", "далайн"],

  // Ногоо, Ургамал
  tomato: ["улаан лооль", "помидор", "лооль"],
  tomatoes: ["улаан лооль", "помидор"],
  cucumber: ["өргөст хэмх", "огурцы"],
  carrot: ["лууван", "луувангийн"],
  onion: ["сонгино", "сонгинын"],
  garlic: ["сармис", "сармисны"],
  lettuce: ["салат", "салатны навч", "байцаа"],
  celery: ["селерей", "яншуй"],
  selleries: ["селерей", "яншуй"],
  parsley: ["яншуй", "яншуйны"],
  pepper: ["чинжүү", "перец", "чинжүүний"],
  sweet: ["амтат", "чихэрлэг"],
  corn: ["эрдэнэ шиш", "кукуруз"],
  pumpkin: ["хулуу", "хулууны"],
  ginger: ["цагаан гаа", "гаа"],
  herbs: ["өвс", "ургамал", "хатаасан ногоо"],
  farm: ["фермийн", "ногооны"],
  plant: ["ургамал", "булцуут"],

  // Гурил, Сүмс, Нарийн боов
  bread: ["талх", "хэрчсэн", "зүссэн"],
  bun: ["талх", "булочка", "бургерын талх"],
  flour: ["гурил", "гурилан"],
  powder: ["нунтаг", "паудэр", "пудр", "хөөлгөгч"],
  power: ["нунтаг", "паудэр"],
  sauce: ["соус", "сүмс", "амтлагч"],
  burger: ["бургер", "бургерын"],
  ketchup: ["кетчуп"],
  mayo: ["майонез"],
  mustard: ["гич", "мустард"],
  oil: ["тос", "ургамлын тос", "олив", "чидун"],
  olive: ["олив", "чидун"],
  vinegar: ["уксус", "цуу"],
  salt: ["давс"],
  tabasco: ["табаско"],
  worchest: ["ворчестер"],
  seasonings: ["амтлагч", "хольц"],
  various: ["төрөл бүрийн", "холимог"],
  chips: ["үртэс", "чипс"],
  slice: ["хэрчим", "зүсэм"],
  piece: ["хэсэг", "хэрчим"],
  stick: ["савх", "мод"],
  velvet: ["велвет", "хамба"],
  ladies: ["савоярди", "хуруу", "жигнэмэг"],
  finger: ["хуруу", "савоярди"],
  baking: ["жигнэх", "хөөлгөгч"],
  dried: ["хатаасан"],
  fresh: ["шинэ", "шинэхэн"],
  sliced: ["зүссэн", "хэрчсэн"],
  hot: ["халуун"],
  black: ["хар", "үхрийн нүд"],
  blue: ["хөх", "цэнхэр"],
  red: ["улаан"],

  // Сав баглаа
  cup: ["аяга", "стакан"],
  lid: ["таг", "бөглөө"],
  straw: ["соруул", "гуурс"],
  napkin: ["сальфетка", "арчуур", "цаас"],
  bag: ["уут", "тор", "хүүдий"],
};

// =========================================================================
// 3. АЯНГА ШИГ ХУРДАН ОНООНЫ МАШИН + АВТОМАТ СУРАЛЦАХ СИСТЕМ
// =========================================================================

export function advancedMongolianVoiceParser(
  rawText: string,
  ingredients: any[],
  learnedAliases: { phrase: string; ingredient_id: string }[] = [],
) {
  let text = rawText.toLowerCase().trim();

  // 1. Амаар хэлсэн тоог цифр болгох
  for (const { w, v } of MN_NUMBERS) {
    const reg = new RegExp(`(^|[\\s,.:;!?])${w}(?=[\\s,.:;!?]|$)`, "gi");
    text = text.replace(reg, `$1${v} `);
  }

  // 2. Тоо ба нэгжийг ялгах
  const numMatch = text.match(
    /(\d+(?:\.\d+)?)\s*(л|литр|l|мл|ml|кг|kg|гр|грамм|gram|ш|ширхэг|хайрцаг|уут|багц|сав)?/,
  );
  if (!numMatch) return null;

  let qty = parseFloat(numMatch[1]);
  const unitStr = numMatch[2] || "";
  if (["л", "литр", "l", "кг", "kg"].includes(unitStr)) {
    qty *= 1000;
  }

  // 3. Үйлдлийг язгуураар нь таних
  let type: "spoilage" | "purchase" | "staff_meal" | "testing" | null = null;
  if (/асг|мууд|гаш|хая|цуц|хагар|уна|дуус|эвд|алд|урс|түлс|хэтрүүл|overpour|over pour/.test(text) || /илүү\s*(хий|цутга|хэм|нэм)/.test(text))
    type = "spoilage";
  else if (/ава|авс|татан|ирл|нэм|худалд|оруул|авчир/.test(text))
    type = "purchase";
  else if (/хоол|идс|уус|ажилчдын|цайны/.test(text)) type = "staff_meal";
  else if (/турш|амт|шалга/.test(text)) type = "testing";

  if (!type) return null;

  // 4. FEEDBACK LOOP: Өмнө нь Gemini-аас суралцсан үгсийг хамгийн түрүүнд шалгах! (0.001ms)
  for (const alias of learnedAliases) {
    if (text.includes(alias.phrase.toLowerCase().trim())) {
      const matched = ingredients.find((i) => i.id === alias.ingredient_id);
      if (matched) {
        return {
          is_transaction: true,
          success: true,
          item_id: matched.id,
          item_name: matched.name,
          unit: matched.unit,
          quantity: type === "purchase" ? Math.abs(qty) : -Math.abs(qty),
          type: type,
          notes: tabletSourceNote(type === "purchase" ? "Орлого" : type === "testing" ? "Туршилт" : type === "staff_meal" ? "Хоол" : "Хаягдал", rawText),
        };
      }
    }
  }

  // 5. ОНООНЫ МАШИН: Таны 100+ барааг үг үгээр нь шалгах
  let bestMatch: any = null;
  let highestScore = 0;

  for (const ing of ingredients) {
    let currentScore = 0;
    const dbNameLower = String(ing?.name || "").toLowerCase().trim();
    if (!dbNameLower) continue;

    // Бүтэн нэрээрээ байвал шууд 100 оноо!
    if (text.includes(dbNameLower)) {
      currentScore += 100;
    }

    const dbWords = dbNameLower.split(/[\s.\-\/]+/);

    for (const word of dbWords) {
      if (word.length < 2) continue;

      if (text.includes(word)) {
        currentScore += 15;
      }

      const mnSynonyms = EN_TO_MN_DICT[word] || [];
      for (const syn of mnSynonyms) {
        if (syn.length <= 2) {
          const safeReg = new RegExp(
            `(^|[\\s,.:;!?])${syn}(?=[\\s,.:;!?]|$)`,
            "i",
          );
          if (safeReg.test(text)) currentScore += 20;
        } else if (text.includes(syn)) {
          currentScore += 20;
        }
      }
    }

    if (currentScore > highestScore) {
      highestScore = currentScore;
      bestMatch = ing;
    }
  }

  // Багадаа 1 үг бүтэн таарсан (20 оноо) байх ёстой
  if (highestScore < 20 || !bestMatch) {
    return null; // Олсонгүй -> Gemini руу илгээнэ!
  }

  return {
    is_transaction: true,
    success: true,
    item_id: bestMatch.id,
    item_name: bestMatch.name,
    unit: bestMatch.unit,
    quantity: type === "purchase" ? Math.abs(qty) : -Math.abs(qty),
    type: type,
    notes: tabletSourceNote(type === "purchase" ? "Орлого" : type === "testing" ? "Туршилт" : type === "staff_meal" ? "Хоол" : "Хаягдал", rawText),
  };
}

// LOCAL FAST PARSER (0.01ms Local Deterministic Matching)
export function fastLocalParse(text: string, ingredientsList: string[]) {
  const lower = text.toLowerCase().trim();

  // 1. Тоо болон нэгж олох
  const numMatch = lower.match(
    /(\d+(?:\.\d+)?)\s*(л|литр|l|мл|ml|кг|kg|гр|грамм|gram|ш|ширхэг)?/,
  );
  if (!numMatch) return null;

  let rawQty = parseFloat(numMatch[1]);
  const rawUnit = numMatch[2] || "";

  // Нэгж стандартчилах (литр -> мл, кг -> грамм)
  if (rawUnit === "л" || rawUnit === "литр" || rawUnit === "l") rawQty *= 1000;
  if (rawUnit === "кг" || rawUnit === "kg") rawQty *= 1000;

  // 2. Үйлдлийн төрөл олох
  let type: "spoilage" | "purchase" | "staff_meal" | "testing" | null = null;
  if (/асга|мууд|гашил|хая|хэтрүүл|overpour|over pour/.test(lower) || /илүү\s*(хий|цутга|хэм|нэм)/.test(lower)) type = "spoilage";
  else if (/ава|авсан|татан/.test(lower)) type = "purchase";
  else if (/хоол|идсэн/.test(lower)) type = "staff_meal";
  else if (/турш|амт/.test(lower)) type = "testing";

  if (!type) return null;

  // 3. Барааны нэр тааруулах
  const matchedIng = (ingredientsList || []).find((ing) =>
    lower.includes(ing.toLowerCase().trim()),
  );
  if (!matchedIng) return null;

  const finalQty = type === "purchase" ? Math.abs(rawQty) : -Math.abs(rawQty);

  return {
    is_transaction: true,
    success: true,
    error_message: null,
    item_name: matchedIng,
    quantity: finalQty,
    type: type,
    notes: `${text} (Local Fast Match)`,
  };
}

export async function parseOperationalText(
  text: string,
  ingredients: { id: string; name: string; unit?: string | null }[],
  learnedAliases: { phrase: string; ingredient_id: string }[] = [],
) {
  // Local parser needs full rows (id, name, unit); the AI prompt needs names only.
  const ingredientsList = (ingredients || [])
    .map((i) => String(i?.name || "").trim())
    .filter(Boolean);
  const localResult = advancedMongolianVoiceParser(
    text,
    ingredients || [],
    learnedAliases,
  );
  if (localResult) return localResult;
  const systemPrompt = `
    You are an expert F&B operations assistant and router. Your job is to classify and parse incoming messages written by baristas or cooks.

    You must respond strictly with a JSON object.

    First, classify if the message is a transaction attempt (the user is explicitly logging/recording waste, a purchase, a staff meal, or testing) or a general conversation (asking a question, greeting you, or requesting a report).

    Keys you must return in JSON:
    - "is_transaction": (boolean. Set to true ONLY if the message is a command to record/log an operation. Set to false if it is a question, greeting, chat, or report request)
    - "success": (boolean. Set to true if is_transaction is true AND you successfully parsed the entry. Set to false if language is unreadable, gibberish, or has errors)
    - "error_message": (string or null. Mongolian error message if success is false)
    - "item_name": (string or null. Must match one of the allowed ingredients list exactly)
    - "quantity": (number or null. Negative for waste/meals/testing, positive for purchases)
    - "type": (string or null. Either "spoilage", "purchase", "testing", or "staff_meal")
    - "extracted_phrase": (string. The exact core noun/item name the user said, EXCLUDING any numbers, units, adjectives and verbs. E.g. if user says "2 литр сүү асгачихлаа", return JUST "сүү". If "урт шар муудсан", return JUST "урт шар").
    - "notes": (string or null. Brief description in Mongolian)

    Allowed ingredients list:
    [${ingredientsList.join(", ")}]

    Rules:
    1. Standardize units: "литр/l" to "ml" (multiply by 1000), "кг/kg" to "gram" (multiply by 1000).
    2. Spoilage/Waste (e.g., "асгав", "асгарсан", "муудсан", "илүү хийсэн", "хэтрүүлж цутгасан", "overpoured"): quantity must be NEGATIVE, type must be "spoilage". For overpouring, keep the words "илүү хийсэн" in "notes".
    3. Purchase (e.g., "авав", "авсан", "татан авалт"): quantity must be POSITIVE, type must be "purchase".
    4. Staff Meal (e.g., "хоолонд орсон", "хооллосон"): quantity must be NEGATIVE, type must be "staff_meal".
    5. Testing (e.g., "туршилт", "амталгаа"): quantity must be NEGATIVE, type must be "testing".
    6. Count / Audit (e.g., "Тооллого хийлээ", "үлдэгдэл байна", "тооллого"): Quantity must be POSITIVE (the exact amount left). Type must be "count".
    Example 1: "10 л сүү асгав" -> {"is_transaction": true, "success": true, "error_message": null, "item_name": "Milk", "quantity": -10000, "type": "spoilage", "notes": "10 литр сүү асгасан"}
    Example 2: "Сүүний хаягдал сүүлийн үед яагаад өндөр байна?" -> {"is_transaction": false, "success": true, "error_message": null, "item_name": null, "quantity": null, "type": null, "notes": null}
  `;

  const key = (process.env.GEMINI_API_KEY || "").replace(/["']/g, "").trim();
  let responseText = "";
  let lastError = "";

  if (key) {
    const ai = new GoogleGenerativeAI(key);
    const model = ai.getGenerativeModel({
      model: "gemini-3.5-flash-lite",
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
        thinkingConfig: { thinkingLevel: "MINIMAL" },
      } as any,
    });
    const request = {
      contents: [
        {
          role: "user" as const,
          parts: [
            { text: `System: ${systemPrompt}\n\nUser Message: "${text}"` },
          ],
        },
      ],
    };
    for (let attempt = 0; attempt < 2 && !responseText; attempt++) {
      try {
        const response = await model.generateContent(request);
        responseText = response.response.text();
      } catch (e: any) {
        lastError = e.message || String(e);
        console.error("parseOperationalText Error:", lastError);
      }
    }
  } else {
    lastError = "GEMINI_API_KEY олдсонгүй (.env.local шалгана уу)";
  }

  if (!responseText) {
    return { is_transaction: false, success: false, ai_failed: true, error_message: lastError };
  }

  try {
    return JSON.parse(responseText.replace(/```json|```/g, "").trim());
  } catch (e) {
    return {
      is_transaction: false,
      success: false,
      error_message: "JSON уншиж чадсангүй.",
    };
  }
}

// Add this helper function in src/lib/gemini.ts:

async function parseReceiptWithGroqVision(
  cleanBase64: string,
  systemPrompt: string,
  mimeType: string = "image/jpeg",
) {
  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) throw new Error("GROQ_API_KEY is not set.");

  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${groqKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "qwen/qwen3.8-27b", // Groq Vision Model
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: systemPrompt },
            {
              type: "image_url",
              image_url: {
                url: `data:${mimeType};base64,${cleanBase64}`,
              },
            },
          ],
        },
      ],
      temperature: 0.1,
      response_format: { type: "json_object" },
    }),
  });

  const data = await res.json();
  if (!res.ok || !data.choices?.[0]?.message?.content) {
    throw new Error(
      data.error?.message || `Groq Vision error (HTTP ${res.status})`,
    );
  }

  const rawText = data.choices[0].message.content
    .replace(/```json|```/g, "")
    .trim();
  return JSON.parse(rawText);
}

// Replace your parseReceiptImage function in src/lib/gemini.ts with this:

export async function parseReceiptImage(
  base64Image: string,
  ingredientsList: string[],
) {
  const systemPrompt = `
  You are an expert receipt OCR assistant. Read the provided Mongolian receipt image carefully.
  Extract every purchased line item into the "purchases" JSON array with ONLY these 5 keys:
  - "item_name": (string, exact product name printed on receipt)
  - "quantity": (number, quantity bought, as printed — do not convert units)
  - "unit": (string or null, printed unit only: "л", "мл", "кг", "гр", "ш", "ширхэг")
  - "total_cost": (number, total price paid for this line)
  - "is_food": (boolean, true if edible restaurant food/ingredient, false if cleaning/packaging/household supply)

  Respond STRICTLY with this JSON format:
  {
    "success": true,
    "purchases": [
      {
        "item_name": "Мишээл ХАР ТАЛХ",
        "quantity": 2,
        "unit": "ш",
        "total_cost": 7800,
        "is_food": true
      },
      {
        "item_name": "Сүү",
        "quantity": 1,
        "unit": "л",
        "total_cost": 4500,
        "is_food": true
      },
      {
        "item_name": "Гарын саван",
        "quantity": 1,
        "unit": "ш",
        "total_cost": 2900,
        "is_food": false
      }
    ]
  }
`;
  // Strip prefix if the base64 string contains "data:image/...;base64,"
  const cleanBase64 = base64Image.replace(/^data:image\/[a-z]+;base64,/, "");
  const geminiKey = (process.env.GEMINI_API_KEY || "")
    .replace(/["']/g, "")
    .trim();

  // 1. Primary Attempt: Google Gemini 3.5 Flash-Lite
  if (geminiKey) {
    try {
      const ai = new GoogleGenerativeAI(geminiKey);
      const model = ai.getGenerativeModel({
        model: "gemini-3.5-flash-lite",
        generationConfig: {
          temperature: 0.1, // Strict, deterministic factual reading
          responseMimeType: "application/json", // Enforces clean JSON
          maxOutputTokens: 2048, // Safe ceiling: never cuts off 10-20 item receipts
          thinkingConfig: { thinkingLevel: "LOW" }, // Fast, but smart enough to read blurry text correctly
        } as any,
      });

      const response = await model.generateContent({
        contents: [
          {
            role: "user",
            parts: [
              { text: systemPrompt },
              { inlineData: { data: cleanBase64, mimeType: "image/jpeg" } },
            ],
          },
        ],
      });

      const responseText = response.response.text();
      if (responseText) {
        return JSON.parse(responseText.replace(/```json|```/g, "").trim());
      }
    } catch (e: any) {
      console.warn(
        "Gemini receipt OCR failed, falling back to Groq Qwen 3.8 Vision:",
        e.message,
      );
    }
  }

  // 2. Fallback: Groq Qwen 3.8 27B Vision
  try {
    const groqResult = await parseReceiptWithGroqVision(
      cleanBase64,
      systemPrompt,
    );
    return groqResult;
  } catch (groqErr: any) {
    console.error("Both Gemini and Groq Vision failed:", groqErr.message);
    return {
      success: false,
      error_message: "Зургийг уншиж чадсангүй. Арай тод дарж дахин илгээнэ үү.",
    };
  }
}


// =========================================================================
// Z ТАЙЛАН УНШИХ (бүтэцтэй JSON, temperature 0). Нэг дуудлага = нэг бие даасан уншилт.
// =========================================================================
const Z_REPORT_PROMPT = [
  'You read a photo of a cafe POS "Z report" (end-of-day sales summary). Read ONLY what is printed. Do not guess.',
  "Return JSON with:",
  '- "readable": false if the photo is blurry, dark, or not a Z report.',
  '- "cut_off": true if part of the item list or the total is cut off or hidden.',
  '- "has_item_lines": true only if the report lists sales per product (name + quantity). False if it shows only totals.',
  '- "lines": one entry per printed product line: "name" (exact printed name), "qty" (quantity sold), "unit_price" (the printed price per unit, often a column named "Үнэ" or "Price", or null), "amount" (the line\'s total sales for that product, often a column named "Нийт борлуулалт", "Дүн", "Total" or "Amount", usually close to qty × unit_price, or null). Never take unit_price or amount from a discount, tax, refund or other column that is 0 or empty for most lines; if you cannot tell which column is the line total, use null instead of 0.',
  '- "report_total": the printed grand total sales amount (often labeled "Нийт дүн", "Нийт борлуулалт", "Нийт", "Grand Total", or "Total") as a plain number, or null if not visible.',
  '- "item_count_total": the printed total number of items sold, or null if not printed.',
  "Numbers must be plain numbers without separators or currency signs. Do not include tax, discount, payment-method or subtotal rows as product lines.",
].join("\n");

const Z_REPORT_SCHEMA = {
  type: "OBJECT",
  properties: {
    readable: { type: "BOOLEAN" },
    cut_off: { type: "BOOLEAN" },
    has_item_lines: { type: "BOOLEAN" },
    lines: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          qty: { type: "NUMBER" },
          unit_price: { type: "NUMBER", nullable: true },
          amount: { type: "NUMBER", nullable: true },
        },
        required: ["name", "qty"],
      },
    },
    report_total: { type: "NUMBER", nullable: true },
    item_count_total: { type: "NUMBER", nullable: true },
  },
  required: ["readable", "cut_off", "has_item_lines", "lines", "report_total"],
};

// Ээлж хаахаас өмнөх хурдан шалгалт: зураг тод, бүтэн, нийт дүн харагдаж байна уу (мөр уншихгүй).
const Z_CHECK_PROMPT = [
  'Look at this photo of a cafe POS "Z report" (end-of-day sales summary). Do not read the lines.',
  "Return JSON with:",
  '- "readable": false if the photo is blurry, too dark, or not a Z report.',
  '- "cut_off": true if part of the item list or the bottom total is cut off or hidden.',
  '- "total_visible": true only if the grand total row is visible and legible.',
].join("\n");

const Z_CHECK_SCHEMA = {
  type: "object",
  properties: {
    readable: { type: "boolean" },
    cut_off: { type: "boolean" },
    total_visible: { type: "boolean" },
  },
  required: ["readable", "cut_off", "total_visible"],
};

/** Нэг хурдан дуудлага. Алдаа гарвал null (дуудагч нь хаахыг хориглохгүй). */
/** Z зургийн бодит төрөл: зөвхөн AI уншдаг төрлүүд, бусад нь jpeg. */
export function zImageMime(raw: unknown): string {
  const v = String(raw || "").toLowerCase();
  return ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"].includes(v) ? v : "image/jpeg";
}

export async function checkZReportImage(base64Image: string, mimeType: string = "image/jpeg"): Promise<unknown | null> {
  if (!geminiApiKey()) return null;
  const cleanBase64 = base64Image.replace(/^data:image\/[a-z]+;base64,/, "");
  try {
    const response = await getGenAI().models.generateContent({
      model: MODELS.flash,
      contents: [
        {
          role: "user",
          parts: [{ text: Z_CHECK_PROMPT }, { inlineData: { data: cleanBase64, mimeType: zImageMime(mimeType) } }],
        },
      ],
      config: {
        temperature: 0,
        responseMimeType: "application/json",
        responseSchema: Z_CHECK_SCHEMA as never,
        maxOutputTokens: 128,
        thinkingConfig: { thinkingLevel: "MINIMAL" } as never,
      },
    });
    const text = (response.text || "").replace(/^[^{]*/, "").replace(/[^}]*$/, "").trim();
    return text ? JSON.parse(text) : null;
  } catch (e: any) {
    console.warn("Gemini Z check failed:", e?.message);
    return null;
  }
}

export async function readZReportImage(base64Image: string, mimeType: string = "image/jpeg"): Promise<unknown | null> {
  const cleanBase64 = base64Image.replace(/^data:image\/[a-z]+;base64,/, "");
  if (geminiApiKey()) {
    try {
      const response = await getGenAI().models.generateContent({
        model: MODELS.flash,
        contents: [
          {
            role: "user",
            parts: [
              { text: Z_REPORT_PROMPT },
              { inlineData: { data: cleanBase64, mimeType: zImageMime(mimeType) } },
            ],
          },
        ],
        config: {
          temperature: 0,
          responseMimeType: "application/json",
          responseSchema: Z_REPORT_SCHEMA as never,
          maxOutputTokens: 4096,
        },
      });
      const text = (response.text || "").replace(/^[^{]*/, "").replace(/[^}]*$/, "").trim();
      if (text) return JSON.parse(text);
    } catch (e: any) {
      console.warn("Gemini Z report read failed, falling back to Groq Vision:", e?.message);
    }
  }
  try {
    return await parseReceiptWithGroqVision(cleanBase64, Z_REPORT_PROMPT, zImageMime(mimeType));
  } catch (err: any) {
    console.error("Z report read failed:", err?.message);
    return null;
  }
}
