const express = require("express");
const multer = require("multer");
const sqlite3 = require("sqlite3").verbose();
const nodemailer = require("nodemailer");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, "data");
const UPLOAD_DIR = path.join(ROOT_DIR, "uploads");
const DB_FILE = path.join(DATA_DIR, "app.db");

const PRODUCTS_FILE = path.join(DATA_DIR, "products.json");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const SESSIONS_FILE = path.join(DATA_DIR, "sessions.json");

const AUTH_COOKIE_NAME = "admin_token";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PAGE_SIZE = 100;
const CONTACT_TARGET_EMAIL = process.env.CONTACT_TARGET_EMAIL || "yehongzhe618@gmail.com";

let db = null;
let mailTransporter = null;

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function readJson(filePath, fallbackValue) {
  try {
    if (!fs.existsSync(filePath)) {
      return fallbackValue;
    }
    const content = fs.readFileSync(filePath, "utf8");
    if (!content.trim()) {
      return fallbackValue;
    }
    return JSON.parse(content);
  } catch (error) {
    console.error("[readJson] Failed:", filePath, error.message);
    return fallbackValue;
  }
}

function randomId(length) {
  return crypto.randomBytes(length).toString("hex");
}

function slugify(text) {
  const value = String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return value || "product";
}

function toNumber(value, defaultValue) {
  if (value === undefined || value === null || value === "") {
    return defaultValue;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : defaultValue;
}

function toBoolean(value, defaultValue) {
  if (value === undefined || value === null || value === "") {
    return defaultValue;
  }
  const normalized = String(value).toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "on" || normalized === "yes";
}

function parseCookies(req) {
  const cookieHeader = req.headers.cookie || "";
  const pairs = cookieHeader.split(";").map((item) => item.trim()).filter(Boolean);
  const result = {};

  for (let i = 0; i < pairs.length; i += 1) {
    const pair = pairs[i];
    const index = pair.indexOf("=");
    if (index === -1) {
      continue;
    }
    const key = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    result[key] = decodeURIComponent(value);
  }

  return result;
}

function setAuthCookie(res, token) {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const securePart = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const cookieValue = `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${securePart}`;
  res.setHeader("Set-Cookie", cookieValue);
}

function clearAuthCookie(res) {
  const securePart = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const cookieValue = `${AUTH_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${securePart}`;
  res.setHeader("Set-Cookie", cookieValue);
}

function hashPassword(password, salt) {
  const effectiveSalt = salt || randomId(16);
  const derived = crypto.scryptSync(password, effectiveSalt, 64).toString("hex");
  return `${effectiveSalt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || storedHash.indexOf(":") === -1) {
    return false;
  }

  const parts = storedHash.split(":");
  const salt = parts[0];
  const hash = parts[1];
  const calculated = crypto.scryptSync(password, salt, 64).toString("hex");

  const hashBuffer = Buffer.from(hash, "hex");
  const calculatedBuffer = Buffer.from(calculated, "hex");
  if (hashBuffer.length !== calculatedBuffer.length) {
    return false;
  }
  return crypto.timingSafeEqual(hashBuffer, calculatedBuffer);
}

function parseJsonArray(value) {
  if (!value) {
    return [];
  }
  if (Array.isArray(value)) {
    return value.filter((item) => typeof item === "string");
  }
  try {
    const parsed = JSON.parse(String(value));
    if (Array.isArray(parsed)) {
      return parsed.filter((item) => typeof item === "string");
    }
  } catch (error) {
    return [];
  }
  return [];
}

function buildTags(featured, hot) {
  const tags = [];
  if (featured) {
    tags.push("featured");
  }
  if (hot) {
    tags.push("hot");
  }
  tags.push("main");
  return tags;
}

function createMailTransporter() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass) {
    return null;
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: String(process.env.SMTP_SECURE || "").toLowerCase() === "true" || port === 465,
    auth: {
      user,
      pass
    }
  });
}

function createContactEmailHtml(payload) {
  const lines = [
    `<p><strong>From Page:</strong> ${payload.sourcePage}</p>`,
    `<p><strong>Name:</strong> ${payload.name || "-"}</p>`,
    `<p><strong>Email:</strong> ${payload.email}</p>`,
    `<p><strong>Company:</strong> ${payload.company || "-"}</p>`,
    `<p><strong>Phone / WhatsApp:</strong> ${payload.phone || "-"}</p>`,
    `<p><strong>Submitted At:</strong> ${payload.createdAt}</p>`,
    "<hr>",
    `<pre style="white-space:pre-wrap;font-family:Arial,Helvetica,sans-serif;">${payload.message}</pre>`
  ];
  return lines.join("\n");
}

async function trySendInquiryMail(payload) {
  if (!mailTransporter) {
    return { enabled: false, sent: false, error: "" };
  }

  const fromName = process.env.SMTP_FROM_NAME || "Linglong Website Inquiry";
  const fromAddress = process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER;

  try {
    await mailTransporter.sendMail({
      from: `"${fromName}" <${fromAddress}>`,
      to: CONTACT_TARGET_EMAIL,
      replyTo: payload.email,
      subject: `[Website Inquiry] ${payload.company || payload.name || "New Buyer Inquiry"}`,
      text: [
        `From Page: ${payload.sourcePage}`,
        `Name: ${payload.name || "-"}`,
        `Email: ${payload.email}`,
        `Company: ${payload.company || "-"}`,
        `Phone: ${payload.phone || "-"}`,
        `Submitted At: ${payload.createdAt}`,
        "",
        "Message:",
        payload.message
      ].join("\n"),
      html: createContactEmailHtml(payload)
    });

    return { enabled: true, sent: true, error: "" };
  } catch (error) {
    return { enabled: true, sent: false, error: error.message || "SMTP send failed" };
  }
}

function normalizeProduct(payload, files, existingProduct) {
  const base = existingProduct || {};
  const nowIso = new Date().toISOString();

  const name = String(payload.name || base.name || "").trim();
  const sku = String(payload.sku || base.sku || "").trim();
  const category = String(payload.category || base.category || "").trim();
  const shortDescription = String(payload.shortDescription || base.shortDescription || "").trim();
  const description = String(payload.description || base.description || "").trim();
  const currency = String(payload.currency || base.currency || "USD").toUpperCase().trim();

  const statusSource = payload.status !== undefined ? payload.status : (base.status || "draft");
  const status = statusSource === "publish" ? "publish" : "draft";

  const stockSource = payload.stockStatus !== undefined ? payload.stockStatus : (base.stockStatus || "instock");
  const stockStatus = stockSource === "outofstock" ? "outofstock" : "instock";

  const regularPrice = toNumber(payload.regularPrice, base.regularPrice != null ? base.regularPrice : null);
  const salePrice = toNumber(payload.salePrice, base.salePrice != null ? base.salePrice : null);
  const stockQuantity = toNumber(payload.stockQuantity, base.stockQuantity != null ? base.stockQuantity : null);

  const featured = toBoolean(payload.featured, Boolean(base.featured));
  const hot = toBoolean(payload.hot, Boolean(base.hot));

  const imageFile = files && files.image && files.image[0] ? files.image[0] : null;
  const galleryFiles = files && files.gallery ? files.gallery : null;

  const imageUrl = imageFile ? `/uploads/${imageFile.filename}` : (base.imageUrl || "");
  const galleryUrls = galleryFiles && galleryFiles.length > 0
    ? galleryFiles.map((item) => `/uploads/${item.filename}`)
    : (Array.isArray(base.galleryUrls) ? base.galleryUrls : []);

  return {
    id: base.id || randomId(8),
    name,
    slug: String(base.slug || payload.slug || slugify(name)).trim(),
    sku,
    category,
    shortDescription,
    description,
    currency: currency || "USD",
    regularPrice,
    salePrice,
    stockStatus,
    stockQuantity,
    status,
    featured,
    hot,
    tags: buildTags(featured, hot),
    imageUrl,
    galleryUrls,
    createdAt: base.createdAt || nowIso,
    updatedAt: nowIso
  };
}

function safeDeleteUploadedFile(fileUrl) {
  if (!fileUrl || typeof fileUrl !== "string") {
    return;
  }
  const relative = fileUrl.replace(/^\//, "");
  const resolved = path.resolve(ROOT_DIR, relative);
  const uploadRoot = path.resolve(UPLOAD_DIR);
  if (!resolved.startsWith(uploadRoot)) {
    return;
  }
  if (fs.existsSync(resolved)) {
    fs.unlinkSync(resolved);
  }
}

function cleanupUploadedFilesFromRequest(files) {
  if (!files) {
    return;
  }
  const imageFiles = Array.isArray(files.image) ? files.image : [];
  const galleryFiles = Array.isArray(files.gallery) ? files.gallery : [];
  imageFiles.concat(galleryFiles).forEach((file) => {
    if (file && file.filename) {
      safeDeleteUploadedFile(`/uploads/${file.filename}`);
    }
  });
}

function seedProducts() {
  const items = [
    {
      name: "Customized High Strength Zinc Die Casting Anlong-Zinc Alloy 1",
      sku: "LL-ZN-001",
      category: "Zinc Alloy Die Casting",
      shortDescription: "Custom zinc die casting for industrial accessory parts.",
      description: "Support mold design, die casting, machining and surface finishing.",
      regularPrice: 0.5,
      salePrice: 0.3,
      status: "publish",
      featured: true,
      hot: false
    },
    {
      name: "Customized High Strength Zinc Alloy Die Casting New Era - Water Outlet Long Cap",
      sku: "LL-ZN-002",
      category: "Zinc Alloy Die Casting",
      shortDescription: "Customized high-strength zinc alloy component.",
      description: "Stable quality for long-term export projects.",
      regularPrice: 0.5,
      salePrice: 0.3,
      status: "publish",
      featured: true,
      hot: false
    },
    {
      name: "Customized High Strength Zice Alloy Dooya Outer End Cover 45-1-43ba-14c",
      sku: "LL-ZN-003",
      category: "Zinc Alloy Die Casting",
      shortDescription: "Precision outer end cover for assembly components.",
      description: "Mold and post-processing service available.",
      regularPrice: 0.5,
      salePrice: 0.3,
      status: "publish",
      featured: true,
      hot: true
    },
    {
      name: "High Quality Stabilization Aluminum Alloy Die Casting for CNC Machine Tool",
      sku: "LL-AL-001",
      category: "Aluminum Alloy Die Casting",
      shortDescription: "Aluminum die casting part for machine structure.",
      description: "High precision with stable dimensional control.",
      regularPrice: 3.5,
      salePrice: null,
      status: "publish",
      featured: false,
      hot: false
    },
    {
      name: "Standard Valve Stems Include TR412, TR413, TR414, TR525 and More",
      sku: "LL-VS-001",
      category: "Valve Stem",
      shortDescription: "Standard rubber valve stems for wheel maintenance.",
      description: "Support bulk orders and private labeling.",
      regularPrice: 0.056,
      salePrice: 0.043,
      status: "publish",
      featured: false,
      hot: true
    },
    {
      name: "Hot-Selling Durable Valve Stem for Light-Duty Truck",
      sku: "LL-VS-002",
      category: "Valve Stem",
      shortDescription: "Durable valve stem for light duty truck applications.",
      description: "OEM and ODM service available.",
      regularPrice: 0.056,
      salePrice: 0.043,
      status: "publish",
      featured: false,
      hot: true
    }
  ];

  return items.map((item) => normalizeProduct(item, null, null));
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    db = new sqlite3.Database(DB_FILE, (error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

function dbExec(sql) {
  return new Promise((resolve, reject) => {
    db.exec(sql, (error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

function dbRun(sql, params) {
  return new Promise((resolve, reject) => {
    db.run(sql, params || [], function onRun(error) {
      if (error) {
        reject(error);
        return;
      }
      resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

function dbGet(sql, params) {
  return new Promise((resolve, reject) => {
    db.get(sql, params || [], (error, row) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(row || null);
    });
  });
}

function dbAll(sql, params) {
  return new Promise((resolve, reject) => {
    db.all(sql, params || [], (error, rows) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(Array.isArray(rows) ? rows : []);
    });
  });
}

function rowToProduct(row) {
  if (!row) {
    return null;
  }

  const featured = Boolean(row.featured);
  const hot = Boolean(row.hot);

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    sku: row.sku || "",
    category: row.category || "",
    shortDescription: row.short_description || "",
    description: row.description || "",
    currency: (row.currency || "USD").toUpperCase(),
    regularPrice: row.regular_price,
    salePrice: row.sale_price === null ? null : row.sale_price,
    stockStatus: row.stock_status || "instock",
    stockQuantity: row.stock_quantity === null ? null : row.stock_quantity,
    status: row.status || "draft",
    featured,
    hot,
    tags: buildTags(featured, hot),
    imageUrl: row.image_url || "",
    galleryUrls: parseJsonArray(row.gallery_urls),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function ensureUniqueSlug(rawSlug, currentId) {
  const baseSlug = slugify(rawSlug || "product");
  let candidate = baseSlug;
  let index = 2;

  while (true) {
    const row = currentId
      ? await dbGet("SELECT id FROM products WHERE slug = ? AND id != ? LIMIT 1", [candidate, currentId])
      : await dbGet("SELECT id FROM products WHERE slug = ? LIMIT 1", [candidate]);

    if (!row) {
      return candidate;
    }

    candidate = `${baseSlug}-${index}`;
    index += 1;
  }
}

async function insertProduct(product) {
  await dbRun(
    `INSERT INTO products (
      id, name, slug, sku, category, short_description, description, currency,
      regular_price, sale_price, stock_status, stock_quantity, status, featured, hot,
      image_url, gallery_urls, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      product.id,
      product.name,
      product.slug,
      product.sku || "",
      product.category || "",
      product.shortDescription || "",
      product.description || "",
      product.currency || "USD",
      product.regularPrice,
      product.salePrice,
      product.stockStatus || "instock",
      product.stockQuantity,
      product.status || "draft",
      product.featured ? 1 : 0,
      product.hot ? 1 : 0,
      product.imageUrl || "",
      JSON.stringify(Array.isArray(product.galleryUrls) ? product.galleryUrls : []),
      product.createdAt,
      product.updatedAt
    ]
  );
}

async function updateProduct(product) {
  await dbRun(
    `UPDATE products SET
      name = ?, slug = ?, sku = ?, category = ?, short_description = ?, description = ?, currency = ?,
      regular_price = ?, sale_price = ?, stock_status = ?, stock_quantity = ?, status = ?,
      featured = ?, hot = ?, image_url = ?, gallery_urls = ?, updated_at = ?
    WHERE id = ?`,
    [
      product.name,
      product.slug,
      product.sku || "",
      product.category || "",
      product.shortDescription || "",
      product.description || "",
      product.currency || "USD",
      product.regularPrice,
      product.salePrice,
      product.stockStatus || "instock",
      product.stockQuantity,
      product.status || "draft",
      product.featured ? 1 : 0,
      product.hot ? 1 : 0,
      product.imageUrl || "",
      JSON.stringify(Array.isArray(product.galleryUrls) ? product.galleryUrls : []),
      product.updatedAt,
      product.id
    ]
  );
}

async function cleanupExpiredSessions() {
  await dbRun("DELETE FROM sessions WHERE expires_at <= ?", [Date.now()]);
}

async function createSchema() {
  await dbExec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      sku TEXT,
      category TEXT,
      short_description TEXT,
      description TEXT,
      currency TEXT NOT NULL,
      regular_price REAL NOT NULL,
      sale_price REAL,
      stock_status TEXT NOT NULL,
      stock_quantity INTEGER,
      status TEXT NOT NULL,
      featured INTEGER NOT NULL DEFAULT 0,
      hot INTEGER NOT NULL DEFAULT 0,
      image_url TEXT,
      gallery_urls TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS inquiries (
      id TEXT PRIMARY KEY,
      source_page TEXT,
      name TEXT,
      email TEXT NOT NULL,
      company TEXT,
      phone TEXT,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL,
      mail_sent INTEGER NOT NULL DEFAULT 0,
      mail_error TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_products_status_updated
      ON products(status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_products_slug ON products(slug);
    CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_inquiries_created ON inquiries(created_at DESC);
  `);
}

async function migrateUsersFromLegacy() {
  const countRow = await dbGet("SELECT COUNT(*) AS count FROM users");
  if (countRow && countRow.count > 0) {
    return;
  }

  const legacyUsers = readJson(USERS_FILE, []);
  let inserted = 0;

  if (Array.isArray(legacyUsers) && legacyUsers.length > 0) {
    for (let i = 0; i < legacyUsers.length; i += 1) {
      const item = legacyUsers[i];
      const username = String(item.username || "").trim();
      const passwordHash = String(item.passwordHash || "").trim();
      if (!username || !passwordHash) {
        continue;
      }

      const id = String(item.id || randomId(8)).trim();
      const role = String(item.role || "admin").trim() || "admin";
      const createdAt = String(item.createdAt || new Date().toISOString());
      const updatedAt = item.updatedAt ? String(item.updatedAt) : null;

      await dbRun(
        "INSERT INTO users (id, username, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        [id, username, passwordHash, role, createdAt, updatedAt]
      );
      inserted += 1;
    }
  }

  if (inserted > 0) {
    return;
  }

  const adminUser = process.env.ADMIN_USER || "admin";
  const adminPass = process.env.ADMIN_PASS || "ChangeMe123!";
  const nowIso = new Date().toISOString();

  await dbRun(
    "INSERT INTO users (id, username, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    [randomId(8), adminUser, hashPassword(adminPass), "admin", nowIso, nowIso]
  );

  console.log("[init] Admin account created:");
  console.log(`       username: ${adminUser}`);
  console.log(`       password: ${adminPass}`);
  console.log("       Please change this password after first login.");
}

function normalizeLegacyProduct(item) {
  const nowIso = new Date().toISOString();
  const id = String(item.id || randomId(8)).trim();
  const name = String(item.name || "").trim();

  if (!name) {
    return null;
  }

  const regularPrice = toNumber(item.regularPrice, null);
  if (regularPrice === null) {
    return null;
  }

  const featured = Boolean(item.featured);
  const hot = Boolean(item.hot);
  const salePrice = toNumber(item.salePrice, null);
  const stockQuantity = toNumber(item.stockQuantity, null);

  return {
    id,
    name,
    slug: String(item.slug || slugify(name)).trim(),
    sku: String(item.sku || "").trim(),
    category: String(item.category || "").trim(),
    shortDescription: String(item.shortDescription || "").trim(),
    description: String(item.description || "").trim(),
    currency: String(item.currency || "USD").toUpperCase().trim() || "USD",
    regularPrice,
    salePrice,
    stockStatus: item.stockStatus === "outofstock" ? "outofstock" : "instock",
    stockQuantity,
    status: item.status === "publish" ? "publish" : "draft",
    featured,
    hot,
    tags: buildTags(featured, hot),
    imageUrl: String(item.imageUrl || "").trim(),
    galleryUrls: parseJsonArray(item.galleryUrls),
    createdAt: String(item.createdAt || nowIso),
    updatedAt: String(item.updatedAt || nowIso)
  };
}

async function migrateProductsFromLegacy() {
  const countRow = await dbGet("SELECT COUNT(*) AS count FROM products");
  if (countRow && countRow.count > 0) {
    return;
  }

  const legacyProducts = readJson(PRODUCTS_FILE, []);
  let inserted = 0;

  if (Array.isArray(legacyProducts) && legacyProducts.length > 0) {
    for (let i = 0; i < legacyProducts.length; i += 1) {
      const product = normalizeLegacyProduct(legacyProducts[i]);
      if (!product) {
        continue;
      }

      const slugBase = product.slug && product.slug !== "product"
        ? product.slug
        : `${slugify(product.name)}-${product.id.slice(0, 6)}`;
      product.slug = await ensureUniqueSlug(slugBase, null);
      await insertProduct(product);
      inserted += 1;
    }
  }

  if (inserted > 0) {
    return;
  }

  const products = seedProducts();
  for (let i = 0; i < products.length; i += 1) {
    const product = products[i];
    const slugBase = `${slugify(product.name)}-${product.id.slice(0, 6)}`;
    product.slug = await ensureUniqueSlug(slugBase, null);
    await insertProduct(product);
  }
}

async function migrateSessionsFromLegacy() {
  const countRow = await dbGet("SELECT COUNT(*) AS count FROM sessions");
  if (countRow && countRow.count > 0) {
    return;
  }

  const legacySessions = readJson(SESSIONS_FILE, []);
  if (!Array.isArray(legacySessions) || legacySessions.length === 0) {
    return;
  }

  const now = Date.now();
  for (let i = 0; i < legacySessions.length; i += 1) {
    const item = legacySessions[i];
    const token = String(item.token || "").trim();
    const userId = String(item.userId || "").trim();
    const createdAt = Number(item.createdAt || now);
    const expiresAt = Number(item.expiresAt || now);
    if (!token || !userId || !Number.isFinite(expiresAt) || expiresAt <= now) {
      continue;
    }
    await dbRun(
      "INSERT OR IGNORE INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
      [token, userId, Number.isFinite(createdAt) ? createdAt : now, expiresAt]
    );
  }
}

async function initializeStorage() {
  ensureDir(DATA_DIR);
  ensureDir(UPLOAD_DIR);
  mailTransporter = createMailTransporter();

  await openDatabase();
  await createSchema();
  await cleanupExpiredSessions();
  await migrateUsersFromLegacy();
  await migrateProductsFromLegacy();
  await migrateSessionsFromLegacy();
}

async function getAuthContext(req) {
  const cookies = parseCookies(req);
  const token = cookies[AUTH_COOKIE_NAME];
  if (!token) {
    return null;
  }

  await cleanupExpiredSessions();

  const row = await dbGet(
    `SELECT
      s.token AS token,
      s.user_id AS session_user_id,
      s.created_at AS session_created_at,
      s.expires_at AS session_expires_at,
      u.id AS user_id,
      u.username AS username,
      u.password_hash AS password_hash,
      u.role AS role
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ?
    LIMIT 1`,
    [token]
  );

  if (!row) {
    return null;
  }

  return {
    token: row.token,
    session: {
      token: row.token,
      userId: row.session_user_id,
      createdAt: row.session_created_at,
      expiresAt: row.session_expires_at
    },
    user: {
      id: row.user_id,
      username: row.username,
      passwordHash: row.password_hash,
      role: row.role
    }
  };
}

function requireAdmin(req, res, next) {
  getAuthContext(req)
    .then((auth) => {
      if (!auth) {
        res.status(401).json({ error: "Unauthorized" });
        return;
      }
      req.auth = auth;
      next();
    })
    .catch(next);
}

function asyncHandler(handler) {
  return function wrapped(req, res, next) {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true, limit: "2mb" }));

app.use("/data", (req, res) => {
  res.status(404).end();
});

const allowedExtensions = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const safeExt = allowedExtensions.has(ext) ? ext : ".jpg";
    cb(null, `${Date.now()}-${randomId(6)}${safeExt}`);
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: 8 * 1024 * 1024,
    files: 9
  },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!allowedExtensions.has(ext)) {
      cb(new Error("Only image files are allowed: jpg, jpeg, png, webp, gif"));
      return;
    }
    cb(null, true);
  }
});

const uploadProductFiles = upload.fields([
  { name: "image", maxCount: 1 },
  { name: "gallery", maxCount: 8 }
]);

function runUpload(req, res, next) {
  uploadProductFiles(req, res, (error) => {
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    next();
  });
}

app.use("/uploads", express.static(UPLOAD_DIR));
app.use(express.static(ROOT_DIR));

app.get("/api/health", asyncHandler(async (req, res) => {
  const dbHealth = await dbGet("SELECT 1 AS ok");
  res.json({ ok: true, db: Boolean(dbHealth) });
}));

app.get("/api/products", asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page || 1));
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(req.query.pageSize || 12)));
  const category = String(req.query.category || "").trim().toLowerCase();
  const search = String(req.query.search || "").trim().toLowerCase();

  const clauses = ["status = 'publish'"];
  const params = [];

  if (category) {
    clauses.push("LOWER(category) = ?");
    params.push(category);
  }

  if (search) {
    const like = `%${search}%`;
    clauses.push("(LOWER(name) LIKE ? OR LOWER(short_description) LIKE ? OR LOWER(description) LIKE ?)");
    params.push(like, like, like);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const countRow = await dbGet(`SELECT COUNT(*) AS count FROM products ${whereSql}`, params);
  const total = countRow ? Number(countRow.count) : 0;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(page, totalPages);
  const offset = (currentPage - 1) * pageSize;

  const rows = await dbAll(
    `SELECT * FROM products ${whereSql} ORDER BY updated_at DESC LIMIT ? OFFSET ?`,
    params.concat([pageSize, offset])
  );

  res.json({
    items: rows.map(rowToProduct),
    total,
    page: currentPage,
    pageSize,
    totalPages
  });
}));

app.get("/api/products/:id", asyncHandler(async (req, res) => {
  const id = String(req.params.id || "").trim();
  const row = await dbGet(
    "SELECT * FROM products WHERE status = 'publish' AND (id = ? OR slug = ?) LIMIT 1",
    [id, id]
  );

  if (!row) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  res.json(rowToProduct(row));
}));

app.post("/api/contact", asyncHandler(async (req, res) => {
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim();
  const company = String(req.body.company || "").trim();
  const phone = String(req.body.phone || "").trim();
  const message = String(req.body.message || "").trim();
  const sourcePage = String(req.body.sourcePage || "").trim() || "unknown";

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: "Valid email is required" });
    return;
  }
  if (!message || message.length < 8) {
    res.status(400).json({ error: "Message must be at least 8 characters" });
    return;
  }

  const inquiryId = randomId(8);
  const createdAt = new Date().toISOString();

  const payload = {
    id: inquiryId,
    name,
    email,
    company,
    phone,
    sourcePage,
    message,
    createdAt
  };

  const mailResult = await trySendInquiryMail(payload);

  await dbRun(
    `INSERT INTO inquiries (
      id, source_page, name, email, company, phone, message, created_at, mail_sent, mail_error
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      inquiryId,
      sourcePage,
      name,
      email,
      company,
      phone,
      message,
      createdAt,
      mailResult.sent ? 1 : 0,
      mailResult.error || ""
    ]
  );

  res.status(201).json({
    ok: true,
    mailSent: mailResult.sent,
    mailEnabled: mailResult.enabled,
    message: mailResult.sent
      ? "Inquiry submitted and email sent successfully."
      : (mailResult.enabled
        ? "Inquiry saved, but email sending failed."
        : "Inquiry saved. Email sending is not configured yet."),
    targetEmail: CONTACT_TARGET_EMAIL
  });
}));

app.post("/api/auth/login", asyncHandler(async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");

  if (!username || !password) {
    res.status(400).json({ error: "Username and password are required" });
    return;
  }

  const row = await dbGet("SELECT * FROM users WHERE username = ? AND role = ? LIMIT 1", [username, "admin"]);
  if (!row || !verifyPassword(password, row.password_hash)) {
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }

  const token = randomId(32);
  const now = Date.now();

  await dbRun(
    "INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
    [token, row.id, now, now + SESSION_TTL_MS]
  );

  setAuthCookie(res, token);
  res.json({
    ok: true,
    user: {
      username: row.username,
      role: row.role
    }
  });
}));

app.post("/api/auth/logout", asyncHandler(async (req, res) => {
  const auth = await getAuthContext(req);
  if (auth) {
    await dbRun("DELETE FROM sessions WHERE token = ?", [auth.token]);
  }
  clearAuthCookie(res);
  res.json({ ok: true });
}));

app.get("/api/auth/me", asyncHandler(async (req, res) => {
  const auth = await getAuthContext(req);
  if (!auth) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  res.json({
    username: auth.user.username,
    role: auth.user.role
  });
}));

app.put("/api/auth/password", requireAdmin, asyncHandler(async (req, res) => {
  const currentPassword = String(req.body.currentPassword || "");
  const newPassword = String(req.body.newPassword || "");
  const user = req.auth.user;

  if (!currentPassword || !newPassword) {
    res.status(400).json({ error: "Current password and new password are required" });
    return;
  }

  if (newPassword.length < 8) {
    res.status(400).json({ error: "New password must be at least 8 characters" });
    return;
  }

  if (!verifyPassword(currentPassword, user.passwordHash)) {
    res.status(400).json({ error: "Current password is incorrect" });
    return;
  }

  await dbRun(
    "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
    [hashPassword(newPassword), new Date().toISOString(), user.id]
  );

  res.json({ ok: true });
}));

app.get("/api/admin/products", requireAdmin, asyncHandler(async (req, res) => {
  const rows = await dbAll("SELECT * FROM products ORDER BY updated_at DESC");
  const items = rows.map(rowToProduct);
  res.json({ items, total: items.length });
}));

app.post("/api/admin/products", requireAdmin, runUpload, asyncHandler(async (req, res) => {
  const product = normalizeProduct(req.body, req.files, null);

  if (!product.name) {
    cleanupUploadedFilesFromRequest(req.files);
    res.status(400).json({ error: "Product name is required" });
    return;
  }
  if (product.regularPrice === null) {
    cleanupUploadedFilesFromRequest(req.files);
    res.status(400).json({ error: "Regular price is required" });
    return;
  }

  const slugBase = product.slug && product.slug !== "product"
    ? product.slug
    : `${slugify(product.name)}-${product.id.slice(0, 6)}`;
  product.slug = await ensureUniqueSlug(slugBase, null);

  await insertProduct(product);
  const created = await dbGet("SELECT * FROM products WHERE id = ? LIMIT 1", [product.id]);

  res.status(201).json(rowToProduct(created));
}));

app.put("/api/admin/products/:id", requireAdmin, runUpload, asyncHandler(async (req, res) => {
  const productId = String(req.params.id || "").trim();
  const existingRow = await dbGet("SELECT * FROM products WHERE id = ? LIMIT 1", [productId]);

  if (!existingRow) {
    cleanupUploadedFilesFromRequest(req.files);
    res.status(404).json({ error: "Product not found" });
    return;
  }

  const existing = rowToProduct(existingRow);
  const updated = normalizeProduct(req.body, req.files, existing);

  if (!updated.name) {
    cleanupUploadedFilesFromRequest(req.files);
    res.status(400).json({ error: "Product name is required" });
    return;
  }
  if (updated.regularPrice === null) {
    cleanupUploadedFilesFromRequest(req.files);
    res.status(400).json({ error: "Regular price is required" });
    return;
  }

  const slugBase = updated.slug && updated.slug !== "product"
    ? updated.slug
    : `${slugify(updated.name)}-${updated.id.slice(0, 6)}`;
  updated.slug = await ensureUniqueSlug(slugBase, updated.id);

  const hasNewImage = Boolean(req.files && req.files.image && req.files.image[0]);
  const hasNewGallery = Boolean(req.files && req.files.gallery && req.files.gallery.length > 0);

  if (hasNewImage && existing.imageUrl && existing.imageUrl !== updated.imageUrl) {
    safeDeleteUploadedFile(existing.imageUrl);
  }

  if (hasNewGallery && Array.isArray(existing.galleryUrls)) {
    existing.galleryUrls.forEach((url) => safeDeleteUploadedFile(url));
  }

  await updateProduct(updated);
  const saved = await dbGet("SELECT * FROM products WHERE id = ? LIMIT 1", [updated.id]);

  res.json(rowToProduct(saved));
}));

app.delete("/api/admin/products/:id", requireAdmin, asyncHandler(async (req, res) => {
  const productId = String(req.params.id || "").trim();
  const row = await dbGet("SELECT * FROM products WHERE id = ? LIMIT 1", [productId]);

  if (!row) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  await dbRun("DELETE FROM products WHERE id = ?", [productId]);

  const removed = rowToProduct(row);
  safeDeleteUploadedFile(removed.imageUrl);
  removed.galleryUrls.forEach((url) => safeDeleteUploadedFile(url));

  res.json({ ok: true });
}));

app.get("/product/:slug", (req, res) => {
  res.sendFile(path.join(ROOT_DIR, "product.html"));
});

app.use((req, res, next) => {
  if (req.path.startsWith("/api/")) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  next();
});

app.use((error, req, res, next) => {
  console.error("[server] Unhandled error:", error);
  res.status(500).json({ error: "Internal server error" });
});

async function startServer() {
  await initializeStorage();

  if (mailTransporter) {
    try {
      await mailTransporter.verify();
      console.log("[mail] SMTP is configured and verified.");
    } catch (error) {
      console.warn("[mail] SMTP is configured but verification failed:", error.message);
    }
  } else {
    console.warn("[mail] SMTP is not configured. Contact form will be saved to DB only.");
  }

  app.listen(PORT, () => {
    console.log(`[server] Running at http://localhost:${PORT}`);
    console.log(`[server] SQLite DB: ${DB_FILE}`);
    console.log(`[mail] Inquiry target email: ${CONTACT_TARGET_EMAIL}`);
  });
}

startServer().catch((error) => {
  console.error("[server] Startup failed:", error);
  process.exit(1);
});

process.on("SIGINT", () => {
  if (!db) {
    process.exit(0);
    return;
  }
  db.close(() => process.exit(0));
});
