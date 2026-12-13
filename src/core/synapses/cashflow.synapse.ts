export interface CashflowInputs {
  initialCash: number;
  initialBank: number;
  cashRevenue: number;
  bankRevenue: number;
  purchasesCashPaid: number;
  purchasesBankPaid: number;
  adjustedOpex: number;
  ownerDraws: number;
  fixedAssetsPaidBank: number;
  /** Recorded opex already split by payment method. Omit when the method was not stored. */
  recordedOpexCash?: number | null;
  recordedOpexBank?: number | null;
  /** Draws whose payment method was stored. */
  recordedDrawCash?: number | null;
  recordedDrawBank?: number | null;
  /** Draws with no payment method. Split 30/70 and labeled as an estimate. */
  unrecordedDraws?: number | null;
}

const OPEX_ESTIMATE = "Тогтмол зардлын бэлэн 20% / банк 80% хуваалт нь тооцоо. Төлбөрийн хэлбэр бүртгэгдээгүй.";
const DRAW_ESTIMATE = "Төлбөрийн хэлбэргүй эзний таталтын бэлэн 30% / банк 70% хуваалт нь тооцоо.";

export function reconcileCashflow(inputs: CashflowInputs) {
  const opexRecorded = inputs.recordedOpexCash != null || inputs.recordedOpexBank != null;
  const cashOutOpexCash = opexRecorded
    ? Math.round(Number(inputs.recordedOpexCash) || 0)
    : Math.round(inputs.adjustedOpex * 0.2);
  const cashOutOpexBank = opexRecorded
    ? Math.round(Number(inputs.recordedOpexBank) || 0)
    : Math.round(inputs.adjustedOpex * 0.8);

  const unknownDraws = inputs.unrecordedDraws != null ? Number(inputs.unrecordedDraws) || 0 : Number(inputs.ownerDraws) || 0;
  const recordedDrawCash = Math.round(Number(inputs.recordedDrawCash) || 0);
  const recordedDrawBank = Math.round(Number(inputs.recordedDrawBank) || 0);
  const estimatedDrawCash = Math.round(unknownDraws * 0.3);
  const estimatedDrawBank = Math.round(unknownDraws * 0.7);
  const cashDraw = recordedDrawCash + estimatedDrawCash;
  const bankDraw = recordedDrawBank + estimatedDrawBank;

  const endCashBalance =
    inputs.initialCash +
    inputs.cashRevenue -
    inputs.purchasesCashPaid -
    cashOutOpexCash -
    cashDraw;

  const endBankBalance =
    inputs.initialBank +
    inputs.bankRevenue -
    inputs.purchasesBankPaid -
    cashOutOpexBank -
    bankDraw -
    inputs.fixedAssetsPaidBank;

  const opexEstimated = !opexRecorded && Number(inputs.adjustedOpex) > 0;
  const drawsEstimated = unknownDraws > 0;
  const estimate_notes = [
    opexEstimated ? OPEX_ESTIMATE : null,
    drawsEstimated ? DRAW_ESTIMATE : null,
  ].filter((line): line is string => Boolean(line));

  return {
    initialCash: inputs.initialCash,
    initialBank: inputs.initialBank,
    cashRevenue: inputs.cashRevenue,
    bankRevenue: inputs.bankRevenue,
    totalRevenue: inputs.cashRevenue + inputs.bankRevenue,
    purchasesCashPaid: inputs.purchasesCashPaid,
    purchasesBankPaid: inputs.purchasesBankPaid,
    cashOutOpexCash,
    cashOutOpexBank,
    opex_split: opexRecorded ? "recorded" : Number(inputs.adjustedOpex) > 0 ? "estimated" : "none",
    ownerDraws: inputs.ownerDraws,
    ownerDrawCashRecorded: recordedDrawCash,
    ownerDrawBankRecorded: recordedDrawBank,
    ownerDrawCashEstimated: estimatedDrawCash,
    ownerDrawBankEstimated: estimatedDrawBank,
    draws_split: Number(inputs.ownerDraws) <= 0 ? "none" : drawsEstimated ? "estimated" : "recorded",
    fixedAssetsPaidBank: inputs.fixedAssetsPaidBank,
    endCashBalance,
    endBankBalance,
    netTotalBalance: endCashBalance + endBankBalance,
    estimate_notes,
  };
}
