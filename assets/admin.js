import {
  canManage, categories, connected, currency, demo, listProducts, node, photoUrl,
  readSiteContent, saveSiteContent, signIn, signOut, sitePhotoUrl, storeProduct,
  uploadPhoto, uploadSitePhoto, adminAccess, requestFirstAccess, consumeAuthReturn,
  beginFirstAccess, completeFirstAccess,
} from "./store.js";

const loginArea = document.querySelector("#login-area");
const loginForm = document.querySelector("#login-form");
const loginMessage = document.querySelector("#login-message");
const adminStatus = document.querySelector("#admin-status");
const panel = document.querySelector("#catalog-admin");
const list = document.querySelector("#admin-products");
const listMessage = document.querySelector("#admin-list-message");
const exit = document.querySelector("#sign-out");
const dialog = document.querySelector("#edit-dialog");
const form = document.querySelector("#product-form");
const editMessage = document.querySelector("#edit-message");
const saveButton = document.querySelector("#save-product");
const photoInput = form.elements.namedItem("photo");
const preview = document.querySelector("#edit-preview");
const sitePanel = document.querySelector("#site-admin");
const siteForm = document.querySelector("#site-form");
const siteMessage = document.querySelector("#site-message");
const siteSaveButton = siteForm.querySelector("button[type=submit]");
const siteFields = [...siteForm.querySelectorAll("input, textarea")];
const sitePhotos = [];
let current = null;
let currentContent = null;
let previewSource = "";
let busy = false;
let imagePending = false;
const firstArea = document.querySelector("#first-access-area");
const firstForm = document.querySelector("#first-access-form");
const firstMessage = document.querySelector("#first-access-message");
const sendVerification = document.querySelector("#send-verification");
const firstAccessButton = document.querySelector("#request-first-access");
let firstEmail = "truedoces@gmail.com";

for (const [id, label] of Object.entries(categories)) {
  const option = node("option", "", label);
  option.value = id;
  form.elements.namedItem("category").append(option);
}

for (const [slot, title] of Object.entries({
  hero: "Foto de abertura", contact: "Foto da área de contato", bolos: "Foto de bolos",
  copos: "Foto de doces no copo", brigadeiros: "Foto de brigadeiros",
})) {
  const field = node("div", "site-photo");
  const label = node("label", "", title);
  const input = node("input");
  input.type = "file";
  input.accept = "image/jpeg,image/png,image/webp";
  const link = node("a", "quiet-link", "Ver foto atual");
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  label.append(input);
  field.append(label, link);
  document.querySelector("#site-photos").append(field);
  sitePhotos.push({ slot, input, link });
}

function message(target, value = "", error = false) {
  target.textContent = value;
  target.hidden = !value;
  target.classList.toggle("error", error);
}

function editableButton(item) {
  const button = node("button", "button button-outline", "Editar");
  button.type = "button";
  button.setAttribute("aria-label", `Editar ${item.name}`);
  button.addEventListener("click", () => openEditor(item));
  return button;
}

async function renderList() {
  const rows = await listProducts(true);
  list.replaceChildren();
  for (const item of rows) {
    const row = node("article", "admin-row");
    const image = photoUrl(item.photo_path);
    if (image) {
      const img = node("img");
      img.src = image;
      img.alt = "";
      img.loading = "lazy";
      row.append(img);
    } else {
      row.append(node("span", "admin-row-thumb"));
    }
    const text = node("div");
    const state = item.active ? "Publicado" : "Oculto";
    const availability = item.made_to_order ? "Sob encomenda" : `Estoque: ${item.stock}`;
    text.append(
      node("h3", "", item.name),
      node("p", "", `${state} · ${currency.format(item.price_cents / 100)} · ${availability}`),
    );
    row.append(text, editableButton(item));
    list.append(row);
  }
  if (!rows.length) list.append(node("p", "", "Cadastre o primeiro produto para começar."));
}

async function showPanel() {
  loginArea.hidden = true;
  firstArea.hidden = true;
  panel.hidden = false;
  sitePanel.hidden = false;
  message(adminStatus);
  await Promise.all([
    renderList().catch(() => {
      message(listMessage, "Não foi possível carregar os produtos. Recarregue a página para tentar novamente.", true);
    }),
    readSiteContent().then(renderSiteEditor).catch(() => {
      message(siteMessage, "Não foi possível carregar os textos e fotos do site. Recarregue a página para tentar novamente.", true);
    }),
  ]);
}

function renderSiteEditor(content) {
  currentContent = content;
  for (const input of siteFields) input.value = content[input.name] ?? "";
  for (const { slot, input, link } of sitePhotos) {
    input.value = "";
    const url = sitePhotoUrl(content[`${slot}_photo_path`]);
    link.hidden = !url || demo;
    if (url && !demo) link.href = url;
    else link.removeAttribute("href");
  }
  siteForm.hidden = false;
}

function picture(url) {
  if (previewSource) URL.revokeObjectURL(previewSource);
  previewSource = "";
  if (url instanceof Blob) {
    previewSource = URL.createObjectURL(url);
    url = previewSource;
  }
  if (url) preview.src = url;
  else preview.removeAttribute("src");
  preview.hidden = !url;
}

function openEditor(item = null) {
  current = item;
  imagePending = false;
  message(editMessage);
  form.reset();
  document.querySelector("#edit-heading").textContent = item ? "Editar produto" : "Novo produto";
  const values = item || { units: 1, stock: 0, category: "bolos" };
  for (const key of ["name", "category", "units", "stock", "weight_g", "description", "allergens"]) {
    form.elements.namedItem(key).value = values[key] ?? "";
  }
  for (const key of ["active", "featured", "made_to_order"]) {
    form.elements.namedItem(key).checked = Boolean(values[key]);
  }
  if (item) form.elements.namedItem("price").value = (item.price_cents / 100).toFixed(2).replace(".", ",");
  photoInput.setCustomValidity("");
  picture(photoUrl(values.photo_path));
  dialog.showModal();
}

async function compress(file) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 15 * 1024 * 1024) {
    throw new Error("Selecione uma foto JPG, PNG ou WebP de até 15 MB.");
  }
  const source = await createImageBitmap(file);
  try {
    const factor = Math.min(1, 1400 / Math.max(source.width, source.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(source.width * factor));
    canvas.height = Math.max(1, Math.round(source.height * factor));
    canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", .87));
    if (!blob || blob.type !== "image/webp") throw new Error("Não foi possível preparar a foto.");
    return blob;
  } finally {
    source.close();
  }
}

function amountInCents(value) {
  const match = value.trim().match(/^(\d{1,7})(?:[,.](\d{1,2}))?$/);
  if (!match) return 0;
  return Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0"));
}

function setSaving(value) {
  busy = value;
  saveButton.disabled = value;
  document.querySelector("#close-editor").disabled = value;
  saveButton.textContent = value ? "Salvando…" : "Salvar produto";
}

async function showFirstAccess(tryProof = false) {
  loginArea.hidden = true;
  panel.hidden = true;
  sitePanel.hidden = true;
  firstArea.hidden = false;
  firstForm.hidden = true;
  sendVerification.hidden = false;
  message(adminStatus);
  message(firstMessage, "Envie um link ao seu e-mail para verificar o primeiro acesso.");
  if (tryProof) {
    try {
      await beginFirstAccess();
      firstForm.hidden = false;
      sendVerification.hidden = true;
      message(firstMessage, "E-mail verificado. Cadastre uma senha pessoal com pelo menos 12 caracteres.");
    } catch (error) {
      message(firstMessage, error.message || "Solicite um novo link de confirmação.", true);
    }
  }
}
async function sendFirstLink() {
  sendVerification.disabled = true;
  firstAccessButton.disabled = true;
  try {
    await requestFirstAccess(firstEmail);
    message(firstMessage, "Se o e-mail estiver cadastrado, você receberá um link. Confira também a pasta de spam.");
  } catch (error) {
    message(firstMessage, error.message || "Não foi possível enviar o e-mail.", true);
  } finally {
    sendVerification.disabled = false;
    firstAccessButton.disabled = false;
  }
}
firstAccessButton.addEventListener("click", async () => {
  const email = loginForm.elements.namedItem("email");
  if (email.value && !email.reportValidity()) return;
  firstEmail = email.value.trim() || "truedoces@gmail.com";
  await showFirstAccess();
});
sendVerification.addEventListener("click", sendFirstLink);
document.querySelector("#cancel-first-access").addEventListener("click", async () => {
  try { await signOut(); } catch {}
  firstArea.hidden = true;
  firstForm.reset();
  loginArea.hidden = false;
  message(loginMessage);
});
firstForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const values = new FormData(firstForm);
  const password = values.get("password");
  if (password !== values.get("confirm") || password.length < 12 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^a-zA-Z0-9]/.test(password)) {
    message(firstMessage, "As senhas devem ser iguais, com 12 caracteres ou mais, maiúscula, minúscula, número e símbolo.", true);
    return;
  }
  const button = firstForm.querySelector("button");
  button.disabled = true;
  try {
    await completeFirstAccess(password);
    firstForm.reset();
    firstArea.hidden = true;
    loginArea.hidden = false;
    message(loginMessage, "Senha cadastrada. Entre novamente com sua nova senha.");
  } catch (error) {
    message(firstMessage, error.message || "Não foi possível concluir o primeiro acesso.", true);
  } finally {
    button.disabled = false;
  }
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submitted = new FormData(loginForm);
  const button = loginForm.querySelector("button");
  button.disabled = true;
  message(loginMessage, "Verificando acesso…");
  try {
    firstEmail = submitted.get("email").trim();
    const access = await signIn(firstEmail, submitted.get("password"));
    loginForm.reset();
    if (access === "pending") await showFirstAccess();
    else await showPanel();
  } catch (error) {
    const content = error.status === 400 ? "E-mail ou senha inválidos." : error.message;
    message(loginMessage, content, true);
  } finally {
    button.disabled = false;
  }
});

exit.addEventListener("click", async () => {
  exit.disabled = true;
  try { await signOut(); } catch { /* A sessão local é limpa mesmo sem resposta. */ }
  panel.hidden = true;
  sitePanel.hidden = true;
  siteForm.hidden = true;
  currentContent = null;
  loginArea.hidden = false;
  list.replaceChildren();
  message(loginMessage, "Sessão encerrada.");
  exit.disabled = false;
});

siteForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentContent || siteSaveButton.disabled) return;
  const changes = Object.fromEntries(siteFields.map((input) => [input.name, input.value.trim()]));
  if (siteFields.some((input) => input.required && !changes[input.name])) {
    message(siteMessage, "Preencha todos os textos e o usuário do Instagram.", true);
    return;
  }
  changes.instagram_handle = changes.instagram_handle.replace(/^@/, "");
  const originalWhatsapp = changes.whatsapp;
  changes.whatsapp = changes.whatsapp.replace(/\D/g, "");
  if (!/^[a-z0-9._]{1,30}$/i.test(changes.instagram_handle)
    || (originalWhatsapp && !/^\d{11,15}$/.test(changes.whatsapp))) {
    message(siteMessage, "Confira o usuário do Instagram e informe o WhatsApp com DDI e DDD, se houver.", true);
    return;
  }
  siteSaveButton.disabled = true;
  exit.disabled = true;
  siteSaveButton.textContent = "Salvando…";
  message(siteMessage);
  try {
    const uploads = await Promise.all(sitePhotos.filter(({ input }) => input.files[0])
      .map(async ({ slot, input }) => ({ slot, blob: await compress(input.files[0]) })));
    for (const { slot, blob } of uploads) changes[`${slot}_photo_path`] = await uploadSitePhoto(slot, blob);
    const saved = await saveSiteContent(changes, currentContent);
    renderSiteEditor(saved);
    message(siteMessage, "Conteúdo salvo e disponível na vitrine.");
  } catch (error) {
    message(siteMessage, error.message || "Não foi possível salvar o conteúdo.", true);
  } finally {
    siteSaveButton.disabled = false;
    exit.disabled = false;
    siteSaveButton.textContent = "Salvar conteúdo";
  }
});
document.querySelector("#new-product").addEventListener("click", () => openEditor());
document.querySelector("#close-editor").addEventListener("click", () => dialog.close());
dialog.addEventListener("cancel", (event) => { if (busy) event.preventDefault(); });
dialog.addEventListener("close", () => picture(""));

photoInput.addEventListener("change", async () => {
  photoInput.setCustomValidity("");
  const file = photoInput.files[0];
  if (!file) {
    imagePending = false;
    picture(photoUrl(current?.photo_path));
    return;
  }
  imagePending = true;
  try {
    const blob = await compress(file);
    if (photoInput.files[0] === file && dialog.open) picture(blob);
  } catch (problem) {
    if (photoInput.files[0] !== file || !dialog.open) return;
    photoInput.setCustomValidity(problem.message || "Não foi possível ler a foto.");
    photoInput.reportValidity();
    picture(photoUrl(current?.photo_path));
  } finally {
    if (photoInput.files[0] === file) imagePending = false;
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy || imagePending) return;
  const data = new FormData(form);
  const price = amountInCents(data.get("price"));
  const name = data.get("name").trim();
  const description = data.get("description").trim();
  const active = data.has("active");
  const file = photoInput.files[0];
  const previous = current;
  if (!name || !description || !price) {
    message(editMessage, "Preencha o nome, as características e um preço válido maior que zero.", true);
    return;
  }
  if (active && !file && !previous?.photo_path) {
    message(editMessage, "Adicione uma foto antes de exibir o produto no cardápio.", true);
    return;
  }
  setSaving(true);
  message(editMessage);
  try {
    const id = previous?.id || crypto.randomUUID();
    const photoPath = file ? await uploadPhoto(id, await compress(file)) : previous?.photo_path || null;
    const saved = await storeProduct({
      id, name, description, active,
      photo_path: photoPath, category: data.get("category"), price_cents: price,
      units: Number(data.get("units")), stock: Number(data.get("stock")), weight_g: Number(data.get("weight_g")),
      made_to_order: data.has("made_to_order"), featured: data.has("featured"),
      allergens: data.get("allergens").trim(),
    }, previous);
    dialog.close();
    message(listMessage, `${saved.name} foi salvo.`);
    try { await renderList(); } catch {
      message(listMessage, "Produto salvo. Recarregue a página para atualizar a lista.");
    }
  } catch (error) {
    message(editMessage, error.message || "Não foi possível salvar o produto.", true);
  } finally {
    setSaving(false);
  }
});

if (demo) {
  document.querySelector("#demo-banner").hidden = false;
  document.querySelector("#admin-brand").href = "./?demo=1";
  document.querySelector("#back-to-store").href = "./?demo=1";
  exit.hidden = true;
  await showPanel();
} else if (!connected) {
  message(adminStatus, "O catálogo administrativo será liberado após a conexão com o Supabase da True Doces.");
} else {
  try {
    const returned = consumeAuthReturn();
    const access = await adminAccess();
    if (access === "active") await showPanel();
    else if (access === "pending") await showFirstAccess(returned);
    else {
      if (access === "relogin") await signOut();
      loginArea.hidden = false;
      message(adminStatus);
    }
  } catch (error) {
    loginArea.hidden = false;
    message(adminStatus, error.message || "Não foi possível verificar o acesso. Tente novamente.", true);
  }
}
