/**
 * Customer bill reprint from the admin, printed through the browser's own print dialog (any
 * printer the computer has, thermal or A4). No local print service is involved.
 *
 * The layout and store details follow the kiosk bill (kiosk-client backendPrintTemplates.js and
 * printOrder.js), so a reprint looks like the bill the guest got.
 */
import api from '../api';
import { getKotCode, getOrderType, getPaymentType, lineLineTotal, lineQty, lineTitle, lineUnitPrice, pickFirst } from './orderFields';

/** Address and registration lines per outlet; keep in step with kiosk-client printOrder.js. */
const STORE_DETAILS = {
  versova: {
    address1: 'Shop no. 202, Aram nagar, JP Rd, Aram Nagar Part 2, Machlimar,',
    address2: 'Versova, Andheri West, Mumbai, Maharashtra 400061',
    gst: '27AA0FH7156G1Z0',
    fssai: '21524006001802',
    cin: '6731',
  },
  bandra: {
    address1: 'Shop No.36/A, Off Carter Rd, Rizvi Complex, Union Park,',
    address2: 'Bandra West, Mumbai, Maharashtra 400050',
    gst: '27AA0FH7156G1Z0',
    fssai: '21524006001802',
    cin: '6731',
  },
};
const NO_DETAILS = { address1: '', address2: '', gst: '', fssai: '', cin: '' };

/** GST on food, shown as CGST + SGST like the kiosk bill. */
const GST_RATE = 0.05;

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (n) => (Number(n) || 0).toFixed(2);

function storeDetailsFor(name) {
  const lower = String(name || '').toLowerCase();
  if (lower.includes('versova')) return STORE_DETAILS.versova;
  if (lower.includes('bandra')) return STORE_DETAILS.bandra;
  return NO_DETAILS;
}

function printTypeLabel(row) {
  const t = getOrderType(row);
  if (t === 'Dine-in') return 'DINE IN';
  if (t === 'Takeaway') return 'TAKE AWAY';
  return t === '—' ? '' : String(t).toUpperCase();
}

function istParts(iso) {
  const d = iso ? new Date(iso) : new Date();
  const opts = { timeZone: 'Asia/Kolkata' };
  return {
    date: d.toLocaleDateString('en-GB', opts),
    time: d.toLocaleTimeString('en-US', { ...opts, hour: '2-digit', minute: '2-digit', hour12: true }),
  };
}

function parseItems(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const v = JSON.parse(raw);
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Builds the bill HTML.
 * @param {object} p
 * @param {object} p.row transaction row (order id, KOT code, order type, payment, store)
 * @param {object} p.details GET /orders/{id} (items, amount, takeaway charges, createdAt)
 * @param {string} p.storeName outlet name printed under the logo
 * @param {string} p.logoUrl absolute URL of the logo image
 */
export function buildBillHtml({ row, details, storeName, logoUrl }) {
  const store = storeDetailsFor(storeName);
  const items = parseItems(details?.items).map((it) => ({
    name: lineTitle(it),
    qty: lineQty(it),
    rate: lineUnitPrice(it),
    total: lineLineTotal(it),
  }));
  const subtotal = items.reduce((s, it) => s + it.total, 0);
  const takeaway = Number(details?.takeaway_charges_with_tax) || 0;
  const gst = Math.round(subtotal * GST_RATE * 100) / 100;
  const payable = Number(details?.amount ?? row?.amount) || 0;
  // The server rounds the total up; a payable clearly below the bill means a discount was applied.
  const discount = subtotal + takeaway + gst - payable;
  const orderId = details?.orderRefId || row?.orderRefId || '';
  const kot = getKotCode(row);
  const paidBy = getPaymentType(row);
  const placed = istParts(details?.createdAt || row?.createdAt);
  const printed = istParts();

  const rows = items
    .map(
      (it) => `
      <div class="item-row">
        <div class="col-desc">${esc(it.name)}</div>
        <div class="col-qty">${esc(it.qty)}</div>
        <div class="col-rate">${money(it.rate)}</div>
        <div class="col-amt">${money(it.total)}</div>
      </div>`
    )
    .join('');

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>Bill - ${esc(kot !== '—' ? kot : orderId)}</title>
<style>
  @page { size: 80mm auto; margin: 3mm; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; font-weight: 900; line-height: 1.3; padding: 2mm 2mm 2mm 6mm; width: 70mm; color: #000; }
  .center { text-align: center; }
  .name-top { font-size: 12px; font-weight: 900; margin-bottom: 1px; }
  .tagline { font-size: 8px; font-weight: 900; margin-bottom: 3px; }
  .logo { display: block; height: 24px; width: auto; margin: 3px auto; filter: brightness(0); }
  .branch { font-size: 11px; font-weight: 900; margin: 2px 0 1px; }
  .address { font-size: 8px; font-weight: 700; }
  .divider { border-bottom: 2px solid #000; margin: 2px 0; }
  .kot { font-size: 11px; font-weight: 900; text-align: center; margin: 3px 0; }
  .info { font-size: 9px; font-weight: 800; margin: 1px 0; line-height: 1.4; }
  .items-header { display: flex; font-weight: 800; border-bottom: 1px solid #000; padding: 1.4px 0; font-size: 10px; margin-top: 4px; }
  .item-row { display: flex; margin: 1px 0; font-size: 10px; font-weight: 700; border-bottom: 1px dashed #000; }
  .col-desc { flex: 2.2; padding-right: 1px; }
  .col-qty { flex: 0.7; text-align: center; }
  .col-rate { flex: 0.9; text-align: center; padding-right: 1px; }
  .col-amt { flex: 0.9; text-align: right; }
  .totals { margin-top: 4px; padding-top: 2px; }
  .total-row { display: flex; justify-content: space-between; font-size: 9px; font-weight: 800; margin: 0.5px 0; line-height: 1.4; }
  .grand { border-top: 1px solid #000; padding-top: 2px; font-size: 11px; font-weight: 900; margin-top: 2px; }
  .reg { font-size: 8px; font-weight: 800; text-align: center; margin: 4px 0; }
  .reg div { margin: 3px 0; }
  .footer { font-size: 10px; font-weight: 900; text-align: center; margin-top: 2px; }
  .reprint { font-size: 8px; font-weight: 700; text-align: center; margin-top: 3px; }
</style>
</head>
<body>
  <div class="center">
    <div class="name-top">Karnataka Tiffin Room</div>
    <div class="tagline">Bringing the flavors of Bengaluru</div>
  </div>
  ${logoUrl ? `<img class="logo" src="${esc(logoUrl)}" alt="KTR" />` : ''}
  <div class="center">
    ${storeName ? `<div class="branch">${esc(storeName)}</div>` : ''}
    ${store.address1 ? `<div class="address">${esc(store.address1)}</div>` : ''}
    ${store.address2 ? `<div class="address">${esc(store.address2)}</div>` : ''}
  </div>
  <div class="divider"></div>
  <div class="kot">KOT: ${esc(kot)}</div>
  <div class="divider"></div>
  <div class="info">BILL NO: ${esc(orderId)}</div>
  <div class="info">DATE: ${esc(placed.date)}</div>
  <div class="info">TIME: ${esc(placed.time)}</div>
  ${printTypeLabel(row) ? `<div class="info">TYPE: ${esc(printTypeLabel(row))}</div>` : ''}
  ${paidBy !== '—' ? `<div class="info">PAID BY: ${esc(String(paidBy).toUpperCase())}</div>` : ''}
  <div class="divider"></div>
  <div class="items-header">
    <div class="col-desc">DESCRIPTION</div>
    <div class="col-qty">QTY</div>
    <div class="col-rate">RATE</div>
    <div class="col-amt">AMOUNT</div>
  </div>
  ${rows}
  <div class="totals">
    <div class="total-row"><span>Total:</span><span>Rs ${money(subtotal)}</span></div>
    ${takeaway > 0 ? `<div class="total-row"><span>Takeaway Charges (Incl. Tax)</span><span>+${money(takeaway)}</span></div>` : ''}
    <div class="total-row"><span>CGST 2.5%</span><span>+${money(gst / 2)}</span></div>
    <div class="total-row"><span>SGST 2.5%</span><span>+${money(gst / 2)}</span></div>
    ${discount >= 1 ? `<div class="total-row"><span>Discount</span><span>-${money(discount)}</span></div>` : ''}
    <div class="total-row grand"><span>PAYABLE AMOUNT:</span><span>Rs ${payable.toFixed(0)}</span></div>
  </div>
  ${
    store.gst
      ? `<div class="reg"><div>GST No: ${esc(store.gst)}</div><div>CIN No: ${esc(store.cin)}</div><div>FSSAI No: ${esc(store.fssai)}</div></div>`
      : ''
  }
  <div class="footer">Thank You &amp; Visit us Again</div>
  <div class="reprint">Reprinted ${esc(printed.date)} ${esc(printed.time)}</div>
</body>
</html>`;
}

/**
 * Prints an HTML document through a hidden frame, so the page itself is not printed.
 * Resolves once the print dialog has been shown.
 */
export function printHtml(html) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
    let done = false;
    // Remove the frame once printing is over (Firefox prints after print() returns).
    const remove = () => frame.remove();
    frame.onload = () => {
      if (done) return;
      done = true;
      try {
        const win = frame.contentWindow;
        win.addEventListener('afterprint', () => setTimeout(remove, 500));
        setTimeout(remove, 120000);
        win.focus();
        win.print();
        resolve();
      } catch (e) {
        remove();
        reject(e);
      }
    };
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
}

/** The store name for a row: its own (multi-store view) or the store this admin is set to. */
async function storeNameFor(row) {
  const own = pickFirst(row, ['store_name', 'storeName']);
  if (own) return String(own);
  const code = localStorage.getItem('KIOSK_STORE_CODE');
  const id = localStorage.getItem('KIOSK_STORE_ID');
  try {
    const res = await api.get('/admin/stores', { params: { active_only: true } });
    const stores = Array.isArray(res.data) ? res.data : [];
    const hit = stores.find((s) => (code && s.store_code === code) || (id && String(s.store_id) === String(id)));
    if (hit?.store_name) return hit.store_name;
  } catch {
    // fall back to the name saved on the config page
  }
  return localStorage.getItem('KIOSK_STORE_NAME') || '';
}

/** Loads the order and opens the print dialog with its bill. */
export async function printOrderBill(row) {
  const orderId = row?.orderRefId;
  if (!orderId || orderId === '—') throw new Error('This row has no order ID');
  const storeId = pickFirst(row, ['store_id', 'storeId']);
  const [detailsRes, storeName] = await Promise.all([
    api.get(`/orders/${encodeURIComponent(orderId)}`, storeId != null ? { storeId } : undefined),
    storeNameFor(row),
  ]);
  const details = detailsRes.data;
  if (parseItems(details?.items).length === 0) throw new Error('This order has no items to print');
  const logoUrl = new URL(`${import.meta.env.BASE_URL || '/'}logo.png`, window.location.origin).href;
  await printHtml(buildBillHtml({ row, details, storeName, logoUrl }));
}
