// Tiny zero-dependency JSON datastore with atomic writes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// TESSORA_DATA_DIR lets tests (or a second shop) run against their own database.
export const DATA_DIR = process.env.TESSORA_DATA_DIR
  ? path.resolve(process.env.TESSORA_DATA_DIR)
  : path.join(ROOT, 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const CATEGORIES = [
  'Lip Products',
  'Makeup',
  'Skincare',
  'Body Care',
  'Perfumes & Mists',
  'Hair Care',
  'Beauty Accessories',
  'Gift Sets'
];

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.pbkdf2Sync(password, salt, 120000, 32, 'sha256').toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt] = stored.split(':');
  const candidate = hashPassword(password, salt);
  const a = Buffer.from(candidate);
  const b = Buffer.from(stored);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function defaults() {
  return {
    settings: {
      storeName: 'Tessora Beauty',
      tagline: 'Your Beauty. Your Aura.',
      whatsapp: '254700000000',
      instagram: 'tessorabeauty',
      tiktok: 'tessorabeauty',
      email: '',
      location: 'Nairobi, Kenya',
      currency: 'KSh',
      deliveryFee: 250,
      freeDeliveryOver: 5000,
      lowStockThreshold: 5,
      announcement: 'Free delivery within Nairobi on orders over KSh 5,000',

      // ---- Delivery by distance (charged per km from the store) ----
      deliveryPerKm: 15,          // KSh charged for every km to the customer
      deliveryBaseFee: 0,         // optional flat fee added on top of the per-km charge
      storeLat: -1.286389,        // store origin used to measure distance (default: Nairobi CBD)
      storeLng: 36.817223,
      mapsApiKey: '',             // Google Maps browser key (Maps JS + Places + Distance Matrix)

      // ---- M-Pesa (Safaricom Daraja STK Push) ----
      mpesaEnabled: false,        // turn the "Pay with M-Pesa" option on once configured
      mpesaEnv: 'sandbox',        // 'sandbox' while testing, 'production' when live
      mpesaType: 'paybill',       // 'paybill' or 'till'
      mpesaShortcode: '',         // Paybill / Head-Office (store) number used to sign the request
      mpesaTill: '',              // Till number (only for Buy Goods); leave blank for Paybill
      mpesaPasskey: '',           // Lipa na M-Pesa Online passkey (kept server-side, never sent to the shop)
      mpesaConsumerKey: '',       // Daraja app consumer key (server-side only)
      mpesaConsumerSecret: '',    // Daraja app consumer secret (server-side only)
      mpesaCallbackUrl: '',       // e.g. https://yourshop.com/api/mpesa/callback (blank = auto from request)

      // ---- Store reports and email alerts ----
      reportEmail: '',            // where the store report is sent (blank = the store email above)
      emailApiKey: '',            // Resend API key; without it, alerts stay in the activity log only
      emailFrom: '',              // e.g. Tessora Beauty <orders@yourdomain.com>
      notifyNewOrder: true,
      notifyPayment: true,
      notifyStatusChange: true,
      notifyAdminChanges: false,  // off by default: every edit is already in the report

      // No built-in starter password: a new shop takes its admin password from
      // the ADMIN_PASSWORD environment variable. Without it, admin sign-in stays
      // refused until ADMIN_PASSWORD is set (see the login route in server.js).
      adminPassword: process.env.ADMIN_PASSWORD ? hashPassword(process.env.ADMIN_PASSWORD) : '',
      passwordIsDefault: false
    },
    products: [],
    orders: [],
    customers: [],   // shoppers with an account
    activity: [],    // the store's paper trail, see lib/activity.js
    counters: { order: 1000 }
  };
}

let state = null;
let freshInstall = false;

// True when this run created the database from scratch (so the startup banner
// can safely print the starting password).
export const isFreshInstall = () => freshInstall;

export function load() {
  if (state) return state;
  // clear temp files left behind if a previous run was killed mid-write
  for (const f of fs.readdirSync(DATA_DIR)) {
    if (f.startsWith('db.json.') && f.endsWith('.tmp')) {
      fs.rmSync(path.join(DATA_DIR, f), { force: true });
    }
  }
  try {
    state = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    // merge any newly added settings keys
    state.settings = { ...defaults().settings, ...state.settings };
    state.products ||= [];
    state.orders ||= [];
    state.customers ||= [];
    state.activity ||= [];
    state.counters ||= { order: 1000 };
  } catch {
    state = defaults();
    freshInstall = true;
    save();
  }
  return state;
}

let writeTimer = null;
export function save() {
  clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    const tmp = `${DB_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
    fs.renameSync(tmp, DB_FILE);
  }, 25);
}

export function saveNow() {
  clearTimeout(writeTimer);
  const tmp = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

export const db = new Proxy({}, {
  get: (_t, key) => load()[key],
  set: (_t, key, value) => { load()[key] = value; save(); return true; }
});

export function newId() {
  return crypto.randomBytes(9).toString('base64url');
}

export function nextOrderCode() {
  const s = load();
  s.counters.order += 1;
  save();
  return `TB-${s.counters.order}`;
}
