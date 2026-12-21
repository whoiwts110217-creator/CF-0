/** Quote math. Empty inputs stay empty. Nothing here is sample shop data. */

function num(value) {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export function emptyQuoteInputs() {
  return {
    customerLabel: "",
    pieceLength: null,
    usableLength: null,
    piecesNeeded: null,
    pricePerStock: null,
    laborHours: null,
    shopRate: null,
    consumables: null,
    outsideServices: null,
    markupPct: null,
    marginPct: null,
  };
}

export function quoteFromInputs(raw) {
  const input = { ...emptyQuoteInputs(), ...raw };
  const errors = [];
  const piece = num(input.pieceLength);
  const usable = num(input.usableLength);
  const pieces = num(input.piecesNeeded);
  const price = num(input.pricePerStock);
  const hours = num(input.laborHours);
  const rate = num(input.shopRate);
  const consumables = num(input.consumables);
  const outside = num(input.outsideServices);
  const markup = num(input.markupPct);
  const margin = num(input.marginPct);

  for (const [label, value] of [
    ["Piece length", piece],
    ["Usable length", usable],
    ["Pieces needed", pieces],
    ["Price per stock unit", price],
    ["Labor hours", hours],
    ["Shop rate", rate],
  ]) {
    if (value != null && value <= 0) errors.push(`${label} must be positive.`);
  }
  if (usable != null && piece != null && usable < piece) {
    errors.push("Usable length is shorter than one piece.");
  }
  if (markup != null && margin != null) {
    errors.push("Set markup or margin, not both. They are not the same number.");
  }
  if (margin != null && margin >= 100) errors.push("Margin must be under 100 percent.");
  if (markup != null && markup < 0) errors.push("Markup cannot be negative.");

  const piecesPerStock = piece != null && usable != null && piece > 0 && usable >= piece
    ? Math.floor(usable / piece)
    : null;
  if (piecesPerStock === 0) errors.push("Usable length does not fit one piece.");

  if (errors.length) {
    return { ok: false, empty: false, sample: false, errors, pricingMethod: null };
  }

  const stockUnits = piecesPerStock && pieces != null
    ? Math.ceil(pieces / piecesPerStock)
    : null;
  const material = stockUnits != null && price != null ? round2(stockUnits * price) : null;
  let piecesUntilNextBar = null;
  if (piecesPerStock && pieces != null) {
    const remainder = pieces % piecesPerStock;
    piecesUntilNextBar = remainder === 0 ? 0 : piecesPerStock - remainder;
  }
  const labor = hours != null && rate != null ? round2(hours * rate) : null;
  const extras = [consumables, outside].filter(v => v != null);
  const other = extras.length ? round2(extras.reduce((a, b) => a + b, 0)) : null;
  const parts = [material, labor, other].filter(v => v != null);
  const cost = parts.length ? round2(parts.reduce((a, b) => a + b, 0)) : null;

  let quoteTotal = null;
  let pricingMethod = null;
  if (cost != null && markup != null) {
    quoteTotal = round2(cost * (1 + markup / 100));
    pricingMethod = "markup";
  } else if (cost != null && margin != null) {
    quoteTotal = round2(cost / (1 - margin / 100));
    pricingMethod = "margin";
  }

  const empty = [piece, usable, pieces, price, hours, rate, consumables, outside, markup, margin]
    .every(v => v == null) && !input.customerLabel;

  return {
    ok: true,
    empty,
    sample: false,
    errors: [],
    piecesPerStock,
    stockUnits,
    material,
    piecesUntilNextBar,
    labor,
    other,
    cost,
    quoteTotal,
    pricingMethod,
    note: empty
      ? "Empty quote shell. No sample numbers."
      : "Computed from the numbers on this card. Markup and margin are labeled separately.",
  };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}
