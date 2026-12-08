/**
 * Laara's Clothing by aRu — website orders → Google Sheet + email + WhatsApp (AiSensy).
 *
 * Setup (once):
 * 1. Create a Google Sheet named "Laara's Website Orders".
 * 2. Extensions → Apps Script. Delete the sample code and paste this whole file. Save.
 * 3. Deploy → New deployment → type "Web app".
 *    Execute as: Me · Who has access: Anyone → Deploy → allow the permissions.
 * 4. Copy the Web app URL (ends in /exec) and send it to Claude, who puts it in
 *    site/shop.html as ORDER_ENDPOINT.
 * After editing this script later: Deploy → Manage deployments → Edit → Version: New version.
 *
 * WhatsApp messages through AiSensy (added 8 Dec 2026; needs the AiSensy Basic plan):
 * Project Settings (gear icon) → Script properties → add:
 *   AISENSY_API_KEY   = your AiSensy API Campaign key (AiSensy → Developer → API Campaign Key)
 *   ADMIN_WHATSAPP    = your own mobile with 91, e.g. 9198xxxxxxxx (NOT the business number)
 * Optional (defaults shown):
 *   CAMPAIGN_ORDER_EN = web_order_booked_en   (API campaign using template laaras_order_booked)
 *   CAMPAIGN_ORDER_HI = web_order_booked_hi   (API campaign using template laaras_order_booked_hi)
 *   CAMPAIGN_ADMIN    = admin_new_order       (API campaign using template laaras_new_order)
 * mkt_optin = customer ticked "new designs and seasonal updates" (consent for marketing broadcasts).
 * Leave a property empty to switch that message off. Every send is logged in the sheet
 * column "whatsapp" so failures are visible.
 */
const ADMIN_EMAIL = 'admin@laarasclothing.in';
const SHEET_NAME = 'Orders';
const COLS = ['ref', 'name', 'mobile', 'address', 'pickup_slot', 'need_by', 'notes',
              'items', 'delivery', 'extras', 'estimated_total', 'wa_optin', 'mkt_optin', 'lang'];
const AISENSY_URL = 'https://backend.aisensy.com/campaign/t1/api/v2';

function doPost(e) {
  const p = (e && e.parameter) || {};
  if (p['bot-field']) return ok_();          // spam trap filled in → ignore
  if (!p.ref || !p.mobile) return ok_();

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
  const header = ['received'].concat(COLS).concat(['status', 'whatsapp']);
  if (sh.getLastRow() === 0) {
    sh.appendRow(header);
    sh.setFrozenRows(1);
  } else if (sh.getLastColumn() < header.length) {
    sh.getRange(1, 1, 1, header.length).setValues([header]);   // add new columns to an old sheet
  }
  const row = [new Date()].concat(COLS.map(c => safe_(p[c]))).concat(['New', '']);
  sh.appendRow(row);
  const rowNo = sh.getLastRow();

  const body = COLS.map(c => c.replace(/_/g, ' ').toUpperCase() + ': ' + (p[c] || '-')).join('\n\n');
  MailApp.sendEmail({
    to: ADMIN_EMAIL,
    subject: 'New website order ' + p.ref + ' · ' + (p.name || '') + ' · ' + (p.estimated_total || ''),
    body: 'A new order was placed on laarasclothing.in\n\n' + body +
          '\n\nWhatsApp the customer: https://wa.me/91' + String(p.mobile).slice(-10) +
          '\nAll orders: ' + ss.getUrl()
  });

  // WhatsApp through AiSensy — never lets a failure stop the order being saved
  const log = [];
  try { log.push(sendCustomer_(p)); } catch (err) { log.push('customer: ' + err); }
  try { log.push(sendAdmin_(p)); } catch (err) { log.push('admin: ' + err); }
  sh.getRange(rowNo, header.length).setValue(log.filter(Boolean).join(' | '));
  return ok_();
}

// Order-booked message to the customer (only if she ticked the WhatsApp updates box).
function sendCustomer_(p) {
  if (p.wa_optin !== 'yes') return 'customer: no opt-in';
  const hi = p.lang === 'hi';
  const campaign = prop_(hi ? 'CAMPAIGN_ORDER_HI' : 'CAMPAIGN_ORDER_EN', hi ? 'web_order_booked_hi' : 'web_order_booked_en');
  if (!campaign) return 'customer: off';
  const day = pickupDay_(p.pickup_slot, hi);
  return 'customer: ' + aisensy_(campaign, '91' + String(p.mobile).slice(-10), p.name,
    [first_(p.name, hi ? 'ग्राहक' : 'there'), p.ref, short_(p.item_summary || p.items, 60), day, p.pickup_slot || '-']);
}

// New-order alert to the owner's own WhatsApp.
function sendAdmin_(p) {
  const to = prop_('ADMIN_WHATSAPP', '');
  const campaign = prop_('CAMPAIGN_ADMIN', 'admin_new_order');
  if (!to || !campaign) return 'admin: off';
  return 'admin: ' + aisensy_(campaign, to, 'Admin',
    [p.ref, short_(p.item_summary || p.items, 60), String(p.estimated_total || '-').replace(/₹/g, ''),
     "Laara's Studio", (pickupDay_(p.pickup_slot, false) + ', ' + (p.pickup_slot || '-'))]);
}

function aisensy_(campaignName, destination, userName, params) {
  const key = prop_('AISENSY_API_KEY', '');
  if (!key) return 'no API key';
  const res = UrlFetchApp.fetch(AISENSY_URL, {
    method: 'post',
    contentType: 'application/json',
    muteHttpExceptions: true,
    payload: JSON.stringify({
      apiKey: key,
      campaignName: campaignName,
      destination: destination,
      userName: String(userName || 'Customer').slice(0, 60),
      source: 'laarasclothing.in',
      templateParams: params.map(v => String(v == null || v === '' ? '-' : v).replace(/\s*\n\s*/g, ' ')),
      tags: ['website-order']
    })
  });
  return res.getResponseCode() + ' ' + res.getContentText().slice(0, 150);
}

// "Today" if the chosen pickup slot hasn't started yet (IST), else "Tomorrow".
function pickupDay_(slot, hi) {
  const m = String(slot || '').match(/(\d{1,2})\s*(am|pm)/i);
  const nowH = Number(Utilities.formatDate(new Date(), 'Asia/Kolkata', 'H'));
  let start = m ? Number(m[1]) % 12 + (m[2].toLowerCase() === 'pm' ? 12 : 0) : 99;
  const today = start > nowH;
  return hi ? (today ? 'आज' : 'कल') : (today ? 'Today' : 'Tomorrow');
}

function first_(name, fallback) {
  const f = String(name || '').trim().split(/\s+/)[0];
  return f ? f.slice(0, 30) : fallback;
}
function short_(v, n) {
  v = String(v || '-').replace(/\s*\n\s*/g, ', ').trim();
  return v.length > n ? v.slice(0, n - 1) + '…' : v;
}
function prop_(k, def) {
  const v = PropertiesService.getScriptProperties().getProperty(k);
  return v === null ? def : v.trim();
}

// Keep text as text (stops numbers losing digits and blocks formulas typed into the form).
function safe_(v) {
  v = String(v || '').slice(0, 2000);
  return /^[=+\-@0-9]/.test(v) ? "'" + v : v;
}

function ok_() {
  return ContentService.createTextOutput('ok');
}

// Run once from the editor (select testWhatsApp → Run) to test without placing an order.
// Sends the customer message to ADMIN_WHATSAPP so you see exactly what customers get.
function testWhatsApp() {
  const me = prop_('ADMIN_WHATSAPP', '');
  const p = { ref: 'LS-TEST-0001', name: 'Test', mobile: me.slice(-10), item_summary: 'Katori blouse × 1',
              items: 'Katori blouse × 1', pickup_slot: '4 pm – 6 pm', estimated_total: '₹408',
              wa_optin: 'yes', lang: 'en' };
  Logger.log(sendCustomer_(p));
  Logger.log(sendAdmin_(p));
}
