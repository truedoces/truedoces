import { config } from "./config.js";

export const categories = Object.freeze({
  bolos: "Bolos",
  copos: "Doces no copo",
  brigadeiros: "Brigadeiros",
  outros: "Outros doces",
});

export const currency = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

export const demo = new URLSearchParams(location.search).get("demo") === "1";
export const connected = /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(config.supabaseUrl)
  && Boolean(config.supabasePublishableKey);

const demoKey = "true-doces-demo-products";
const demoContentKey = "true-doces-demo-content";
const demoPhotos = {
  "./assets/bolos.webp": new URL("./bolos.webp", import.meta.url).href,
  "./assets/copos.webp": new URL("./copos.webp", import.meta.url).href,
  "./assets/brigadeiros.webp": new URL("./brigadeiros.webp", import.meta.url).href,
};
const baseUrl = config.supabaseUrl.replace(/\/$/, "");
const sessionKey = `true-doces-session:${baseUrl}`;
let session = null;
let refreshTask = null;

export const defaultSiteContent = Object.freeze({
  hero_title: "Seu momento",
  hero_highlight: "mais doce.",
  hero_description: "Um doce para presentear, celebrar ou guardar só para você.",
  catalog_title: "Escolha o seu",
  catalog_highlight: "favorito.",
  contact_title: "Giovanna",
  contact_highlight: "Barros.",
  contact_description: "Receber amigos, presentear alguém ou comemorar uma data? Conte à Giovanna o que você tem em mente e combine sabores, quantidades e disponibilidade para a sua encomenda.",
  contact_button: "Falar com a Giovanna",
  instagram_handle: "truedoces_",
  whatsapp: "",
  hero_photo_path: null,
  contact_photo_path: null,
  bolos_photo_path: null,
  copos_photo_path: null,
  brigadeiros_photo_path: null,
});

const samples = [
  { id: "demo-bolo", name: "Bolo com cobertura de chocolate", description: "Exemplo de ficha. Informe aqui a massa, a cobertura e o rendimento.", category: "bolos", units: 1, stock: 6, weight_g: 900, price_cents: 9200, active: true, featured: true, made_to_order: true, photo_path: "./assets/bolos.webp", allergens: "" },
  { id: "demo-copo", name: "Doce no copo", description: "Exemplo de ficha. Descreva os recheios e as camadas do doce.", category: "copos", units: 1, stock: 12, weight_g: 220, price_cents: 1800, active: true, featured: false, made_to_order: false, photo_path: "./assets/copos.webp", allergens: "" },
  { id: "demo-brigadeiro", name: "Caixa de brigadeiros", description: "Exemplo de ficha. Informe os sabores e o acabamento dos brigadeiros.", category: "brigadeiros", units: 6, stock: 8, weight_g: 120, price_cents: 3600, active: true, featured: false, made_to_order: false, photo_path: "./assets/brigadeiros.webp", allergens: "" },
];

function readDemo() {
  try {
    const stored = localStorage.getItem(demoKey);
    if (stored) return JSON.parse(stored);
  } catch {
    // O navegador pode impedir o uso de armazenamento local.
  }
  return samples.map((item) => ({ ...item }));
}

function saveDemo(rows) {
  localStorage.setItem(demoKey, JSON.stringify(rows));
}

function saveSession(data) {
  session = data ? { ...data, expires_at: data.expires_at || Date.now() / 1000 + data.expires_in } : null;
  try {
    if (session) sessionStorage.setItem(sessionKey, JSON.stringify(session));
    else sessionStorage.removeItem(sessionKey);
  } catch {
    // A sessão continua disponível na página atual.
  }
  return session;
}

try {
  session = JSON.parse(sessionStorage.getItem(sessionKey) || "null");
} catch {
  session = null;
}

async function call(path, { method = "GET", payload, token, headers = {}, signal } = {}) {
  const requestHeaders = { apikey: config.supabasePublishableKey, ...headers };
  if (token) requestHeaders.Authorization = `Bearer ${token}`;
  let body = payload;
  if (payload !== undefined && !(payload instanceof Blob)) {
    requestHeaders["Content-Type"] = "application/json";
    body = JSON.stringify(payload);
  }
  const response = await fetch(`${baseUrl}${path}`, {
    method, headers: requestHeaders, body, signal: signal || AbortSignal.timeout(15000),
  });
  const raw = await response.text();
  let result = null;
  if (raw) {
    try { result = JSON.parse(raw); } catch { result = raw; }
  }
  if (!response.ok) {
    const problem = new Error(result?.message || result?.msg || result?.error_description || "A operação não foi concluída.");
    problem.status = response.status;
    throw problem;
  }
  return result;
}

async function getToken() {
  if (!session) throw new Error("Entre novamente para continuar.");
  if (session.expires_at > Date.now() / 1000 + 35) return session.access_token;
  if (!refreshTask) {
    refreshTask = call("/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      payload: { refresh_token: session.refresh_token },
    }).then((next) => saveSession(next)).catch((error) => {
      if ([400, 401, 403].includes(error.status)) saveSession(null);
      throw error;
    }).finally(() => { refreshTask = null; });
  }
  return (await refreshTask).access_token;
}

export async function adminAccess() {
  if (demo) return "active";
  if (!connected || !session) return "none";
  return call("/rest/v1/rpc/truedoces_admin_access", {
    method: "POST", token: await getToken(), payload: {},
  });
}

export async function signIn(email, password) {
  const next = await call("/auth/v1/token?grant_type=password", {
    method: "POST", payload: { email, password },
  });
  saveSession(next);
  const access = await adminAccess();
  if (access === "active" || access === "pending") return access;
  await signOut();
  throw new Error("Esta conta não tem acesso à administração da True Doces.");
}

export async function canManage() {
  return (await adminAccess()) === "active";
}

export async function requestFirstAccess(email) {
  if (demo || !connected) throw new Error("Primeiro acesso indisponível neste ambiente.");
  await call("/auth/v1/recover?redirect_to=" + encodeURIComponent("https://truedoces.com.br/admin.html"), {
    method: "POST", payload: { email: email.trim() },
  });
}

export function consumeAuthReturn() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const query = new URLSearchParams(location.search);
  const type = hash.get("type");
  const token = hash.get("access_token");
  const refresh = hash.get("refresh_token");
  const problem = hash.get("error_description") || query.get("error_description");
  if (problem || token) history.replaceState(null, "", location.pathname);
  if (problem) throw new Error("O link de acesso expirou ou é inválido. Solicite outro e-mail.");
  if (token && refresh && ["recovery", "invite", "magiclink"].includes(type)) {
    saveSession({ access_token: token, refresh_token: refresh, expires_in: Number(hash.get("expires_in")) || 3600 });
    return true;
  }
  return false;
}

export async function beginFirstAccess() {
  await call("/rest/v1/rpc/truedoces_begin_first_access", {
    method: "POST", token: await getToken(), payload: {},
  });
}

export async function completeFirstAccess(password) {
  if (typeof password !== "string" || password.length < 12 || password.length > 128) throw new Error("Use de 12 a 128 caracteres.");
  const token = await getToken();
  await call("/auth/v1/user", { method: "PUT", token, payload: { password } });
  await call("/auth/v1/logout?scope=others", { method: "POST", token });
  await call("/rest/v1/rpc/truedoces_complete_first_access", { method: "POST", token, payload: {} });
  await signOut();
}

export async function signOut() {
  try {
    if (session) await call("/auth/v1/logout?scope=local", {
      method: "POST", token: await getToken(), signal: AbortSignal.timeout(5000),
    });
  } finally {
    saveSession(null);
  }
}

export function availableUnits(product) {
  return product.made_to_order ? 99 : Math.min(99, Number(product.stock));
}

export async function listProducts(admin = false) {
  if (demo) return readDemo().filter((item) => admin || item.active);
  if (!connected) return [];
  const query = admin
    ? "select=id,name,description,category,units,stock,weight_g,price_cents,active,featured,made_to_order,photo_path,allergens,updated_at&order=updated_at.desc"
    : "select=id,name,description,category,units,stock,weight_g,price_cents,active,featured,made_to_order,photo_path,allergens&active=eq.true&order=featured.desc,name.asc";
  return call(`/rest/v1/truedoces_products?${query}`, { token: admin ? await getToken() : undefined });
}

export function photoUrl(path) {
  if (!path) return "";
  if (demo) return demoPhotos[path] || (/^data:image\/webp;base64,/.test(path) ? path : "");
  if (!connected || !/^[a-z0-9-]+\/[a-z0-9-]+\.webp$/i.test(path)) return "";
  return `${baseUrl}/storage/v1/object/public/truedoces-product-photos/${path}`;
}

export async function storeProduct(record, previous) {
  if (demo) {
    const all = readDemo();
    const saved = { ...record, updated_at: new Date().toISOString() };
    saveDemo([saved, ...all.filter((item) => item.id !== saved.id)]);
    return saved;
  }
  const token = await getToken();
  const commonHeaders = { Prefer: "return=representation" };
  if (!previous) {
    return (await call("/rest/v1/truedoces_products", {
      method: "POST", payload: record, token, headers: commonHeaders,
    }))[0];
  }
  const recordPath = `/rest/v1/truedoces_products?id=eq.${record.id}&updated_at=eq.${encodeURIComponent(previous.updated_at)}`;
  const updated = await call(recordPath, {
    method: "PATCH", payload: record, token, headers: commonHeaders,
  });
  if (!updated.length) throw new Error("Este produto foi alterado em outra sessão. Recarregue o painel e tente novamente.");
  return updated[0];
}

async function uploadToBucket(bucket, folder, blob) {
  if (demo) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Não foi possível ler a foto."));
      reader.readAsDataURL(blob);
    });
  }
  const path = `${folder}/${crypto.randomUUID()}.webp`;
  await call(`/storage/v1/object/${bucket}/${path}`, {
    method: "POST", payload: blob, token: await getToken(),
    headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=31536000, immutable" },
  });
  return path;
}

export function uploadPhoto(id, blob) {
  return uploadToBucket("truedoces-product-photos", id, blob);
}

export function uploadSitePhoto(slot, blob) {
  return uploadToBucket("truedoces-site-photos", slot, blob);
}

export function sitePhotoUrl(path) {
  if (!path) return "";
  if (demo) return /^data:image\/webp;base64,/.test(path) ? path : "";
  if (!connected || !/^(hero|contact|bolos|copos|brigadeiros)\/[a-f0-9-]{36}\.webp$/.test(path)) return "";
  return `${baseUrl}/storage/v1/object/public/truedoces-site-photos/${path}`;
}

export async function readSiteContent() {
  if (demo) {
    try {
      return { ...defaultSiteContent, ...JSON.parse(localStorage.getItem(demoContentKey) || "null") };
    } catch {
      return { ...defaultSiteContent };
    }
  }
  if (!connected) return { ...defaultSiteContent };
  const [content] = await call("/rest/v1/truedoces_site_content?id=eq.true");
  if (!content) throw new Error("O conteúdo do site ainda não foi configurado no Supabase.");
  return content;
}

export async function saveSiteContent(changes, previous) {
  if (demo) {
    const saved = { ...previous, ...changes };
    localStorage.setItem(demoContentKey, JSON.stringify(saved));
    return saved;
  }
  const path = `/rest/v1/truedoces_site_content?id=eq.true&updated_at=eq.${encodeURIComponent(previous.updated_at)}`;
  const [saved] = await call(path, {
    method: "PATCH", payload: changes, token: await getToken(), headers: { Prefer: "return=representation" },
  });
  if (!saved) throw new Error("O conteúdo foi alterado em outra sessão. Recarregue o painel antes de salvar.");
  return saved;
}

export function instagramUrl(content) {
  const handle = /^[a-z0-9._]{1,30}$/i.test(content.instagram_handle) ? content.instagram_handle : defaultSiteContent.instagram_handle;
  return `https://www.instagram.com/${handle}/`;
}

export function contactUrl(content, message = "") {
  const whatsapp = content.whatsapp;
  if (!/^\d{11,15}$/.test(whatsapp)) return instagramUrl(content);
  return `https://wa.me/${whatsapp}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
}

export function node(tag, className, content) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (content != null) item.textContent = content;
  return item;
}
