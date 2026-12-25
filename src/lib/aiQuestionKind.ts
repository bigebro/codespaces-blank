/** Ээлж хэн, хэзээ, нээлттэй эсэх тухай асуулт (кирилл ба латин бичлэг). */
const SHIFT_ASK = /ээлж|eelj|ejil|\bshift|ажилласан|ajillasan|хэн (байсан|байгаа|бна)|hen (baisan|baigaa|baina)/;

export function isShiftLookupQuestion(text: string) {
  return SHIFT_ASK.test(String(text || "").toLowerCase());
}

/** Борлуулалтын асуулт. */
export function isSalesLookupQuestion(text: string) {
  return /борлуулалт|borluulalt|\bsales\b|зарагдсан|zaragdsan/.test(String(text || "").toLowerCase());
}
