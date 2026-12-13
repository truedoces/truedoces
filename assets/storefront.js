import {
  availableUnits, categories, contactUrl, currency, defaultSiteContent, demo, instagramUrl,
  listProducts, node, photoUrl, readSiteContent, sitePhotoUrl,
} from "./store.js";

const filterRow = document.querySelector("#filters");
const grid = document.querySelector("#products");
const status = document.querySelector("#catalog-status");
const catalogContact = document.querySelector("#catalog-contact");
const categoryCards = document.querySelectorAll("[data-category]");
const bag = document.querySelector("#bag");
const productDialog = document.querySelector("#product-dialog");
const bagLines = document.querySelector("#bag-lines");
const bagSummary = document.querySelector("#bag-summary");
const bagFeedback = document.querySelector("#bag-feedback");
const bagCounter = document.querySelector(".bag-count");
const orderLink = document.querySelector("#send-order");

let products = [];
let filter = "all";
let orderText = "";
let siteContent = defaultSiteContent;
let bagItems = {};
const bagKey = demo ? "true-doces-demo-bag" : "true-doces-bag";

try {
  const cached = JSON.parse(localStorage.getItem(bagKey) || "{}");
  if (cached && typeof cached === "object" && !Array.isArray(cached)) {
    bagItems = Object.fromEntries(Object.entries(cached).filter(([id, amount]) => (
      /^[a-z0-9-]{1,50}$/i.test(id) && Number.isInteger(amount) && amount >= 1 && amount <= 99
    )));
  }
} catch {
  bagItems = {};
}

function updateBag(product, delta) {
  const current = bagItems[product.id] || 0;
  const next = Math.max(0, Math.min(availableUnits(product), current + delta));
  if (next) bagItems[product.id] = next;
  else delete bagItems[product.id];
  try { localStorage.setItem(bagKey, JSON.stringify(bagItems)); } catch { /* Mantém a sacola na sessão. */ }
  renderBag();
}

function control(label, className, action) {
  const button = node("button", className, label);
  button.type = "button";
  button.addEventListener("click", action);
  return button;
}

function displaySpecs(item) {
  const specs = [`${item.units} ${item.units === 1 ? "unidade" : "unidades"}`];
  if (item.weight_g) specs.push(`${new Intl.NumberFormat("pt-BR").format(item.weight_g)} g`);
  if (item.made_to_order) specs.push("Sob encomenda");
  else if (item.stock === 0) specs.push("Indisponível");
  return specs.join(" · ");
}

function imageFor(item) {
  const src = photoUrl(item.photo_path);
  if (!src) return null;
  const img = node("img");
  img.src = src;
  img.alt = item.name;
  img.loading = "lazy";
  return img;
}

function addToOrder(item) {
  updateBag(item, 1);
  if (productDialog.open) productDialog.close();
  if (!bag.open) bag.showModal();
}

function showProduct(item) {
  document.querySelector("#product-title").textContent = item.name;
  const detail = document.querySelector("#product-detail");
  detail.replaceChildren();
  const image = imageFor(item);
  if (image) detail.append(image);
  detail.append(node("p", "product-card-meta", displaySpecs(item)));
  if (item.description) detail.append(node("p", "", item.description));
  if (item.allergens) detail.append(node("p", "", `Alérgenos: ${item.allergens}`));
  detail.append(node("p", "product-card-price", currency.format(item.price_cents / 100)));
  const add = control("Adicionar ao pedido", "button button-dark", () => addToOrder(item));
  add.disabled = !availableUnits(item);
  detail.append(add);
  productDialog.showModal();
}

function productCard(item) {
  const card = node("article", "product-card");
  const img = imageFor(item);
  if (img) {
    const frame = node("figure");
    frame.append(img);
    card.append(frame);
  }
  const body = node("div", "product-card-body");
  body.append(
    node("h3", "", item.name),
    node("p", "product-card-meta", displaySpecs(item)),
    node("p", "product-card-price", currency.format(item.price_cents / 100)),
  );
  const actions = node("div", "product-card-actions");
  actions.append(
    control("Ver detalhes", "button button-outline", () => showProduct(item)),
  );
  const add = control("Adicionar", "button button-dark", () => addToOrder(item));
  add.disabled = !availableUnits(item);
  actions.append(add);
  body.append(actions);
  card.append(body);
  return card;
}

function setFilter(next, scroll = false) {
  filter = next;
  renderCatalog();
  if (scroll) {
    const target = document.querySelector("#produtos");
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
  }
}

function renderCatalog() {
  const visible = filter === "all" ? products : products.filter((item) => item.category === filter);
  for (const button of document.querySelectorAll("[data-category], [data-filter]")) {
    button.setAttribute("aria-pressed", String((button.dataset.category || button.dataset.filter) === filter));
  }
  grid.replaceChildren(...visible.map(productCard));
  status.textContent = visible.length ? "" : filter === "all"
    ? "Fale com a Giovanna para consultar as opções disponíveis."
    : "Consulte as opções desta categoria com a Giovanna.";
  catalogContact.hidden = Boolean(visible.length);
}

function renderBag() {
  const focusKey = bagLines.contains(document.activeElement)
    ? document.activeElement.dataset.step
    : null;
  const current = products.flatMap((product) => {
    const count = Math.min(bagItems[product.id] || 0, availableUnits(product));
    return count ? [{ product, count }] : [];
  });
  const totalItems = current.reduce((sum, item) => sum + item.count, 0);
  const totalValue = current.reduce((sum, { count, product }) => sum + count * product.price_cents, 0);
  bagCounter.textContent = String(totalItems);
  bagCounter.setAttribute("aria-label", `${totalItems} ${totalItems === 1 ? "item" : "itens"}`);
  bagLines.replaceChildren();
  bagFeedback.hidden = true;
  bagSummary.hidden = !totalItems;
  if (!totalItems) {
    bagLines.append(node("p", "", "Escolha um doce do cardápio para montar seu pedido."));
    if (focusKey) bag.querySelector("[data-close]").focus();
    return;
  }
  for (const { product, count } of current) {
    const line = node("div", "bag-line");
    line.append(node("h3", "bag-line-name", product.name));
    const counter = node("div", "bag-line-counter");
    const minus = control("−", "icon-button", () => updateBag(product, -1));
    minus.setAttribute("aria-label", `Diminuir quantidade de ${product.name}`);
    minus.dataset.step = `${product.id}-minus`;
    const plus = control("+", "icon-button", () => updateBag(product, 1));
    plus.setAttribute("aria-label", `Aumentar quantidade de ${product.name}`);
    plus.dataset.step = `${product.id}-plus`;
    plus.disabled = count >= availableUnits(product);
    counter.append(minus, node("span", "", String(count)), plus);
    line.append(counter, node("p", "product-card-meta", currency.format(count * product.price_cents / 100)));
    bagLines.append(line);
  }
  const formatted = currency.format(totalValue / 100);
  document.querySelector("#bag-total").textContent = formatted;
  const summary = current.map(({ product, count }) => `${count} × ${product.name} (${currency.format(count * product.price_cents / 100)})`);
  orderText = ["Olá, Giovanna! Gostaria de consultar esta encomenda:", ...summary, `Subtotal: ${formatted}`, "Podemos combinar disponibilidade e entrega ou retirada?"].join("\n");
  orderLink.href = contactUrl(siteContent, orderText);
  orderLink.hidden = demo;
  orderLink.textContent = orderLink.href.includes("wa.me/") ? "Conversar pelo WhatsApp" : "Abrir Instagram da True Doces";
  if (focusKey) {
    const nextFocus = [...bagLines.querySelectorAll("[data-step]:not(:disabled)")].find((button) => button.dataset.step === focusKey);
    (nextFocus || bag.querySelector("[data-close]")).focus();
  }
}

document.querySelectorAll("[data-open-bag]").forEach((button) => button.addEventListener("click", () => {
  renderBag();
  bag.showModal();
}));
document.querySelectorAll("dialog [data-close]").forEach((button) => button.addEventListener("click", () => button.closest("dialog").close()));
document.querySelector("#copy-order").addEventListener("click", async () => {
  bagFeedback.hidden = false;
  try {
    await navigator.clipboard.writeText(orderText);
    bagFeedback.textContent = "Resumo copiado.";
  } catch {
    bagFeedback.textContent = orderText;
    bagFeedback.style.whiteSpace = "pre-line";
  }
});

for (const [key, label] of Object.entries({ all: "Todos", ...categories })) {
  const button = control(label, "filter", () => setFilter(key));
  button.dataset.filter = key;
  filterRow.append(button);
}
for (const button of categoryCards) {
  button.addEventListener("click", () => setFilter(button.dataset.category, true));
}

const menuButton = document.querySelector(".menu-toggle");
const menu = document.querySelector(".main-nav");
function setMenu(open) {
  menuButton.setAttribute("aria-expanded", String(open));
  menuButton.setAttribute("aria-label", open ? "Fechar menu" : "Abrir menu");
  menu.classList.toggle("is-open", open);
}
menuButton.addEventListener("click", () => setMenu(menuButton.getAttribute("aria-expanded") !== "true"));
menu.addEventListener("click", (event) => { if (event.target.closest("a")) setMenu(false); });
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menuButton.getAttribute("aria-expanded") === "true") {
    setMenu(false);
    menuButton.focus();
  }
});

if (demo) {
  const banner = node("p", "demo-banner", "Demonstração privada. Produtos e valores fictícios. ");
  const adminLink = node("a", "", "Testar o painel");
  adminLink.href = "./admin.html?demo=1";
  banner.append(adminLink);
  document.querySelector("main").prepend(banner);
}
const hero = document.querySelector(".hero");
const heroImage = new Image();
heroImage.onload = () => hero.classList.add("has-hero");
heroImage.src = new URL("./hero.webp", import.meta.url).href;

function setTitle(selector, title, highlight, lineBreak = false) {
  document.querySelector(selector).replaceChildren(
    title, lineBreak ? node("br") : " ", node("em", "", highlight),
  );
}

function setPhoto(image, path) {
  const url = sitePhotoUrl(path);
  if (!url) return;
  const original = image.src;
  image.addEventListener("error", () => { image.src = original; }, { once: true });
  image.src = url;
}

function showSiteContent(content) {
  siteContent = content;
  setTitle("#hero-title", content.hero_title, content.hero_highlight, true);
  setTitle("#collection-title", content.catalog_title, content.catalog_highlight);
  setTitle("#founder-title", content.contact_title, content.contact_highlight, true);
  document.querySelector(".hero-description").textContent = content.hero_description;
  document.querySelector("#contact-description").textContent = content.contact_description;

  const contact = document.querySelector("[data-contact]");
  contact.textContent = content.contact_button;
  contact.href = contactUrl(content, "Olá! Gostaria de conversar sobre uma encomenda da True Doces.");
  const handle = document.querySelector("[data-instagram-handle]");
  handle.textContent = `@${content.instagram_handle}`;
  handle.href = instagramUrl(content);
  document.querySelector("[data-instagram]").href = handle.href;
  setPhoto(document.querySelector("#contact-photo"), content.contact_photo_path);
  for (const card of categoryCards) {
    setPhoto(card.querySelector("img"), content[`${card.dataset.category}_photo_path`]);
  }

  const heroUrl = sitePhotoUrl(content.hero_photo_path);
  if (heroUrl) {
    const customHero = new Image();
    customHero.onload = () => {
      hero.style.setProperty("--hero-image", `url("${heroUrl}")`);
      hero.classList.add("has-hero");
      document.querySelector(".hero-caption").hidden = true;
    };
    customHero.src = heroUrl;
  }
  renderBag();
}

if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  if ("IntersectionObserver" in globalThis) {
    const reveal = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("visible");
          reveal.unobserve(entry.target);
        }
      }
    }, { threshold: 0.08 });
    document.documentElement.classList.add("motion");
    document.querySelectorAll("[data-reveal]").forEach((element) => reveal.observe(element));
  }
  let scheduled = false;
  addEventListener("scroll", () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      hero.style.setProperty("--hero-shift", `${Math.min(scrollY, hero.offsetHeight) * 0.045}px`);
      scheduled = false;
    });
  }, { passive: true });
}

status.textContent = "Carregando cardápio…";
const siteContentReady = readSiteContent().then(showSiteContent).catch(() => showSiteContent(defaultSiteContent));
try {
  products = await listProducts();
  renderCatalog();
  renderBag();
} catch {
  renderCatalog();
  status.textContent = "O cardápio está temporariamente indisponível.";
}
await siteContentReady;
