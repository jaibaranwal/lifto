import { describe, expect, it } from 'vitest';
import { parseInvoiceText } from '../ocr/parser/invoiceParser';

describe('Invoice text parser', () => {
  it('extracts Indian GST invoice seller, GSTIN, date, total, and warranty months', () => {
    const raw = `
      CROMA RETAIL INDIA PVT LTD
      GSTIN: 27AABCI1234F1Z5
      Invoice No: INV-2026-9914
      Date: 15-May-2026
      LG 260L Double Door Refrigerator  1  INR 28,990.00
      Manufacturer Warranty: 24 months comprehensive
      Grand Total: INR 28,990.00
    `;

    const draft = parseInvoiceText(raw, 'pdfjs-text', 0.92, 'INR');
    expect(draft.status).toBe('needs-review');
    expect(draft.fields.sellerTaxId.value).toBe('27AABCI1234F1Z5');
    expect(draft.fields.invoiceNumber.value).toBe('INV-2026-9914');
    expect(draft.fields.purchaseDate.value).toBe('2026-05-15');
    expect(draft.fields.purchasePriceMinor.value).toBe(2899000);
    expect(draft.fields.purchasePriceMinor.currency).toBe('INR');
    expect(draft.fields.brand.value).toBe('LG');
    expect(draft.fields.category.value).toBe('appliance');
    expect(draft.fields.warrantyMonths.value).toBe(24);
  });

  it('extracts GSTIN, GST tax amount (without mistaking 18% rate or GSTIN prefix), brand/model, and onsite warranty', () => {
    const raw = `
      Vendor: Reliance Digital Retail Ltd
      GSTIN: 29ABCDE1234F1Z5
      Invoice No: RD-BLR-2026-4412
      Date: 2026-08-19
      Product Description: Sony Bravia OLED 55 TV
      Model No: XR55A80L
      GST @ 18%: INR 19,828.98
      Grand Total: INR 129,990.00
      Warranty: 2 Years Onsite Warranty
    `;

    const draft = parseInvoiceText(raw, 'tesseract-js', 0.89, 'INR');
    expect(draft.status).toBe('needs-review');
    expect(draft.fields.sellerName.value).toBe('Reliance Digital Retail Ltd');
    expect(draft.fields.sellerTaxId.value).toBe('29ABCDE1234F1Z5');
    expect(draft.fields.invoiceNumber.value).toBe('RD-BLR-2026-4412');
    expect(draft.fields.purchaseDate.value).toBe('2026-08-19');
    expect(draft.fields.name.value).toBe('Sony Bravia OLED 55 TV');
    expect(draft.fields.brand.value).toBe('Sony');
    expect(draft.fields.model.value).toBe('XR55A80L');
    expect(draft.fields.taxAmountMinor.value).toBe(1982898);
    expect(draft.fields.purchasePriceMinor.value).toBe(12999000);
    expect(draft.fields.warrantyMonths.value).toBe(24);
  });

  it('gracefully marks empty or unreadable extraction as failed without inventing values', () => {
    const emptyDraft = parseInvoiceText('   ', 'tesseract-wasm', 0, 'INR');
    expect(emptyDraft.status).toBe('failed');
    expect(emptyDraft.fields.purchasePriceMinor.value).toBeNull();
    expect(emptyDraft.fields.purchaseDate.value).toBeNull();
  });
});
