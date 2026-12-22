import { MAX_RAW_TEXT_CHARS, type AssetCategory } from '../constants.js';
import { isValidCalendarDate } from '../dates.js';
import { toMinorUnits } from '../money.js';
import type { InvoiceDraft, InvoiceLineItemDraft } from '../schemas/index.js';

const KNOWN_BRANDS = [
  'Apple', 'Samsung', 'LG', 'Sony', 'Dell', 'HP', 'Lenovo', 'Asus', 'Acer',
  'Bosch', 'Whirlpool', 'IFB', 'Daikin', 'Voltas', 'Blue Star', 'Godrej',
  'Philips', 'Dyson', 'Xiaomi', 'OnePlus', 'Canon', 'Nikon', 'Fujifilm',
  'Honda', 'Hyundai', 'Maruti', 'Tata', 'Royal Enfield', 'TVS', 'Bajaj',
  'IKEA', 'Wakefit', 'Stanley', 'Makita', 'DeWalt', 'AeroPure', 'Havells',
];

const CATEGORY_KEYWORDS: Array<{ category: AssetCategory; keywords: string[] }> = [
  { category: 'electronics', keywords: ['laptop', 'macbook', 'phone', 'iphone', 'tablet', 'ipad', 'monitor', 'tv', 'television', 'oled', 'router', 'ssd', 'headphone', 'earbud', 'speaker'] },
  { category: 'appliance', keywords: ['refrigerator', 'fridge', 'washing machine', 'air conditioner', 'ac ', 'purifier', 'microwave', 'oven', 'dishwasher', 'geyser', 'chimney', 'coffee', 'vacuum'] },
  { category: 'vehicle', keywords: ['car', 'scooter', 'motorcycle', 'bike', 'tyre', 'battery', 'vehicle', 'chassis'] },
  { category: 'camera-personal', keywords: ['camera', 'lens', 'tripod', 'gimbal', 'dslr', 'mirrorless', 'watch', 'smartwatch'] },
  { category: 'furniture', keywords: ['sofa', 'chair', 'desk', 'table', 'bed', 'mattress', 'wardrobe', 'bookshelf', 'cabinet'] },
  { category: 'tools', keywords: ['drill', 'wrench', 'saw', 'multimeter', 'toolkit', 'pressure washer', 'inverter'] },
];

const MONTHS: Record<string, string> = {
  jan: '01', january: '01', feb: '02', february: '02', mar: '03', march: '03',
  apr: '04', april: '04', may: '05', jun: '06', june: '06',
  jul: '07', july: '07', aug: '08', august: '08', sep: '09', sept: '09', september: '09',
  oct: '10', october: '10', nov: '11', november: '11', dec: '12', december: '12',
};

function parseDateCandidate(rawText: string): {
  value: string | null;
  confidence: number;
  source: string | null;
} {
  const isoMatch = rawText.match(/\b(20\d{2})[-/](0[1-9]|1[0-2])[-/](0[1-9]|[12]\d|3[01])\b/);
  if (isoMatch) {
    const candidate = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    if (isValidCalendarDate(candidate)) {
      return { value: candidate, confidence: 0.92, source: 'iso-date' };
    }
  }

  const textMonthMatch = rawText.match(
    /\b(0?[1-9]|[12]\d|3[01])[\s-/](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*[\s,-/]+(20\d{2})\b/i
  );
  if (textMonthMatch) {
    const d = textMonthMatch[1].padStart(2, '0');
    const m = MONTHS[textMonthMatch[2].toLowerCase()];
    const y = textMonthMatch[3];
    const candidate = `${y}-${m}-${d}`;
    if (m && isValidCalendarDate(candidate)) {
      return { value: candidate, confidence: 0.9, source: 'named-month-date' };
    }
  }

  const dmyMatch = rawText.match(/\b(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-](20\d{2})\b/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = dmyMatch[3];
    const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (isValidCalendarDate(candidate)) {
      const ambiguous = day <= 12 && month <= 12 && day !== month;
      return {
        value: candidate,
        confidence: ambiguous ? 0.48 : 0.85,
        source: ambiguous ? 'dmy-ambiguous' : 'dmy-date',
      };
    }
  }

  return { value: null, confidence: 0, source: null };
}

function detectCurrency(rawText: string): string {
  if (/\bINR\b|₹|Rs\.?/i.test(rawText)) return 'INR';
  if (/\bUSD\b|\$/i.test(rawText)) return 'USD';
  if (/\bEUR\b|€/i.test(rawText)) return 'EUR';
  if (/\bGBP\b|£/i.test(rawText)) return 'GBP';
  return 'INR';
}

function extractTotalMinor(rawText: string, currency: string): {
  value: number | null;
  confidence: number;
  source: string | null;
} {
  const totalRegex =
    /(?:grand\s+total|total\s+payable|net\s+payable|invoice\s+total|amount\s+payable|total)\s*[:-]?\s*(?:INR|Rs\.?|₹|\$|€|£)?\s*([\d,]+(?:\.\d{1,2})?)/gi;
  const matches = [...rawText.matchAll(totalRegex)];
  if (matches.length > 0) {
    const last = matches[matches.length - 1];
    const minor = toMinorUnits(last[1], currency);
    if (minor !== undefined && minor > 0) {
      return { value: minor, confidence: 0.86, source: 'total-anchor' };
    }
  }

  const currencySymbolRegex = /(?:₹|INR|Rs\.?|\$|€|£)\s*([\d,]+(?:\.\d{1,2})?)/gi;
  const amounts: number[] = [];
  for (const m of rawText.matchAll(currencySymbolRegex)) {
    const minor = toMinorUnits(m[1], currency);
    if (minor !== undefined && minor > 0) amounts.push(minor);
  }
  if (amounts.length > 0) {
    return { value: Math.max(...amounts), confidence: 0.55, source: 'max-currency-amount' };
  }

  return { value: null, confidence: 0, source: null };
}

export function parseInvoiceText(
  rawTextInput: string,
  ocrProvider: string,
  baseConfidence = 0.75,
  defaultCurrency = 'INR'
): InvoiceDraft {
  const rawText = rawTextInput.slice(0, MAX_RAW_TEXT_CHARS).trim();
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 1);

  const currency = rawText ? detectCurrency(rawText) : defaultCurrency;
  const dateParsed = parseDateCandidate(rawText);
  const priceParsed = extractTotalMinor(rawText, currency);

  const taxMatch =
    rawText.match(
      /(?:total\s+tax|tax\s+amount|gst\s+amount|cgst\s*\+\s*sgst|igst)\s*[:-]?\s*(?:INR|Rs\.?|₹|\$|€|£)?\s*([\d,]+(?:\.\d{1,2})?)(?!\s*%)/i
    ) ??
    rawText.match(
      /\bgst(?:\s*(?:@|\(\s*)\s*\d+(?:\.\d+)?\s*%?\)?)?\s*[:-]+\s*(?:INR|Rs\.?|₹|\$|€|£)?\s*([\d,]+(?:\.\d{1,2})?)(?!\s*%)/i
    );
  const taxAmountMinor = taxMatch ? toMinorUnits(taxMatch[1], currency) ?? null : null;

  const invMatch = rawText.match(
    /\b(?:invoice\s*(?:no|num|number|#)|bill\s*(?:no|num|number|#)|inv\s*(?:no|num|number|#)|inv\s*[:#-])\s*[:.#-]?\s*([A-Z0-9][A-Z0-9-/]{2,30})/i
  );

  const gstinMatch = rawText.match(/\b(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/);

  const soldByMatch = rawText.match(/(?:sold\s+by|seller|vendor|dealer|billed\s+by)\s*[:-]?\s*([^\n]{3,80})/i);
  const sellerName = soldByMatch
    ? soldByMatch[1].trim()
    : lines[0] && !/invoice|tax|bill/i.test(lines[0])
      ? lines[0].slice(0, 80)
      : null;

  let warrantyMonths: number | null = null;
  const yearWarranty =
    rawText.match(
      /(\d{1,2})\s*(?:year|yr)s?\s*(?:(?:manufacturer|standard|brand|company|onsite|on-site|comprehensive|extended)\s+)*warranty/i
    ) ??
    rawText.match(
      /(?:(?:manufacturer|standard|brand|company|onsite|on-site|comprehensive|extended)\s+)*warranty(?:\s+(?:duration|period|term))?\s*[:-]?\s*(\d{1,2})\s*(?:year|yr)s?/i
    );
  const monthWarranty =
    rawText.match(
      /(\d{1,3})\s*months?\s*(?:(?:manufacturer|standard|brand|company|onsite|on-site|comprehensive|extended)\s+)*warranty/i
    ) ??
    rawText.match(
      /(?:(?:manufacturer|standard|brand|company|onsite|on-site|comprehensive|extended)\s+)*warranty(?:\s+(?:duration|period|term))?\s*[:-]?\s*(\d{1,3})\s*months?/i
    );
  if (yearWarranty) warrantyMonths = Number(yearWarranty[1]) * 12;
  else if (monthWarranty) warrantyMonths = Number(monthWarranty[1]);

  const returnMatch = rawText.match(/(\d{1,2})\s*[- ]?days?\s*return/i);
  const returnWindowDays = returnMatch ? Number(returnMatch[1]) : null;

  const lower = rawText.toLowerCase();
  const matchedBrand = KNOWN_BRANDS.find((b) => lower.includes(b.toLowerCase())) ?? null;

  let matchedCategory: AssetCategory | null = null;
  for (const entry of CATEGORY_KEYWORDS) {
    if (entry.keywords.some((kw) => lower.includes(kw))) {
      matchedCategory = entry.category;
      break;
    }
  }

  const serialMatch = rawText.match(/(?:serial\s*(?:no|number|#)|s\/n|imei)\s*[:.-]?\s*([A-Z0-9-]{5,40})/i);
  const modelMatch = rawText.match(/(?:model\s*(?:no|number)?|mdl)\s*[:.-]?\s*([A-Z0-9-]{2,30})/i);

  const lineItems: InvoiceLineItemDraft[] = [];
  const itemLineRegex =
    /^(.{4,80}?)(?:\s*[-|]\s*|\s+)(?:qty[:\s]*)?(\d{1,2})(?:\s*[-|]\s*|\s+)(?:INR|Rs\.?|₹|\$|€|£)?\s*([\d,]+(?:\.\d{1,2})?)$/i;
  for (const line of lines) {
    if (/total|subtotal|gst|tax|discount|shipping|invoice|warranty|gstin|date/i.test(line)) continue;
    const m = line.match(itemLineRegex);
    if (m) {
      const amountMinor = toMinorUnits(m[3], currency) ?? null;
      if (amountMinor && amountMinor > 0) {
        lineItems.push({
          description: m[1].trim(),
          qty: Number(m[2]),
          amountMinor,
          currency,
        });
      }
    }
  }

  const productLabelMatch = rawText.match(
    /(?:product\s*(?:name|description)?|item\s*(?:name|description)?)\s*[:-]\s*([^\n]{3,90})/i
  );

  const candidateName =
    lineItems[0]?.description ??
    (productLabelMatch ? productLabelMatch[1].trim() : null) ??
    lines.find(
      (l) =>
        l.length >= 4 &&
        l.length <= 90 &&
        !/tax\s*invoice|gstin|sold\s*by|vendor|seller|total|subtotal|date|page\s+\d/i.test(l) &&
        l !== sellerName
    ) ??
    null;

  return {
    fields: {
      name: {
        value: candidateName,
        confidence: candidateName ? Math.min(baseConfidence, lineItems.length > 0 ? 0.78 : 0.46) : 0,
        source: lineItems.length > 0 ? 'line-item-1' : candidateName ? 'text-line' : null,
      },
      brand: {
        value: matchedBrand,
        confidence: matchedBrand ? 0.8 : 0,
        source: matchedBrand ? 'brand-dictionary' : null,
      },
      model: {
        value: modelMatch ? modelMatch[1] : null,
        confidence: modelMatch ? 0.75 : 0,
        source: modelMatch ? 'model-anchor' : null,
      },
      serialNumber: {
        value: serialMatch ? serialMatch[1] : null,
        confidence: serialMatch ? 0.78 : 0,
        source: serialMatch ? 'serial-anchor' : null,
      },
      category: {
        value: matchedCategory,
        confidence: matchedCategory ? 0.72 : 0,
        source: matchedCategory ? 'category-keywords' : null,
      },
      purchaseDate: dateParsed,
      purchasePriceMinor: {
        ...priceParsed,
        currency,
      },
      taxAmountMinor: {
        value: taxAmountMinor,
        confidence: taxAmountMinor ? 0.74 : 0,
        source: taxAmountMinor ? 'tax-anchor' : null,
      },
      sellerName: {
        value: sellerName,
        confidence: sellerName ? (soldByMatch ? 0.82 : 0.45) : 0,
        source: soldByMatch ? 'seller-anchor' : sellerName ? 'header-line' : null,
      },
      sellerTaxId: {
        value: gstinMatch ? gstinMatch[1] : null,
        confidence: gstinMatch ? 0.9 : 0,
        source: gstinMatch ? 'gstin-regex' : null,
      },
      invoiceNumber: {
        value: invMatch ? invMatch[1] : null,
        confidence: invMatch ? 0.84 : 0,
        source: invMatch ? 'invoice-anchor' : null,
      },
      warrantyMonths: {
        value: warrantyMonths,
        confidence: warrantyMonths ? 0.78 : 0,
        source: warrantyMonths ? 'warranty-phrase' : null,
      },
      returnWindowDays: {
        value: returnWindowDays,
        confidence: returnWindowDays ? 0.72 : 0,
        source: returnWindowDays ? 'return-phrase' : null,
      },
    },
    lineItems,
    rawText,
    ocrProvider,
    status: rawText.length > 0 ? 'needs-review' : 'failed',
  };
}
