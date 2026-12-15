/* Bandeja KNOVA · v4 (15 dic 2026)
   Chats de WhatsApp, Instagram y Messenger con IA, búsqueda y CRM de prospectos. */
"use strict";

const SUPABASE_URL = "https://jphhbjioeupfefreagxs.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_ZpO36OX0o8PhZPK5RsSJMg_fk6i7Lvq";
const RECOVERY = /type=(recovery|invite)/.test(location.hash);
const params = new URLSearchParams(location.search);
const SOLO = params.get("solo") === "1";
if (SOLO) document.body.classList.add("solo");

const CH = { whatsapp: ["W", "WhatsApp"], instagram: ["I", "Instagram"], messenger: ["F", "Facebook"] };
const NET_ORDER = ["whatsapp", "instagram", "messenger"];
const STATUS = { bot: "Bot", needs_human: "Pide persona", human: "Atendiendo", closed: "Cerrado" };
const ETAPAS = [
  ["nuevo", "Nuevo", "#8c97ae"], ["contactado", "Contactado", "#5b8cff"], ["interesado", "Interesado", "#a78bfa"],
  ["cotizado", "Cotizado", "#f0cf86"], ["negociando", "Negociando", "#f59e0b"], ["ganado", "Ganado", "#3fb68b"], ["perdido", "Perdido", "#f06a4b"],
];
const ETAPA = Object.fromEntries(ETAPAS.map(([id, nombre, color]) => [id, { nombre, color }]));
const ACTIVA = (e) => e !== "ganado" && e !== "perdido";
const RUBROS = ["Tienda", "Panadería", "Restaurante", "Ferretería", "Ropa", "Belleza", "Distribuidora", "Servicios", "Otro"];
const PLANES = [["", "Sin definir"], ["cloud", "Cloud · Q150/mes"], ["multi", "Multiplataforma · Q250/mes"], ["no_sabe", "Aún no sabe"]];

/* ============================================================
   DATOS (Supabase)
   ============================================================ */
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const sinTabla = (e) => e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|Could not find the table/i.test(e.message || ""));
const store = {
  async session() { return (await sb.auth.getSession()).data.session; },
  async login(email, password) { const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw error; },
  async me() { return (await sb.auth.getUser()).data.user?.email; },
  async conversations() {
    const { data, error } = await sb.from("conversations").select("*").order("last_message_at", { ascending: false }).limit(500);
    if (error) throw error;
    return data || [];
  },
  async conversation(id) { const { data } = await sb.from("conversations").select("*").eq("id", id).maybeSingle(); return data; },
  async messages(id) {
    const { data, error } = await sb.from("messages").select("*").eq("conversation_id", id).order("created_at").limit(1000);
    if (error) throw error;
    return data || [];
  },
  async update(id, patch) { const { error } = await sb.from("conversations").update(patch).eq("id", id); if (error) throw error; },
  async mediaUrl(ruta) {
    const { data, error } = await sb.storage.from("media").createSignedUrl(ruta, 3600);
    if (error) throw error;
    return data.signedUrl;
  },
  async send(id, text) {
    const { data, error } = await sb.functions.invoke("send-message", { body: { conversation_id: id, text } });
    if (error || data?.error) throw new Error(data?.error || error.message);
  },
  async searchMessages(q) {
    const patron = "%" + q.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
    const { data, error } = await sb.from("messages").select("id,conversation_id,body,created_at,sender")
      .ilike("body", patron).neq("sender", "system").order("created_at", { ascending: false }).limit(60);
    if (error) throw error;
    return data || [];
  },
  // ---- CRM ----
  async leads() {
    const { data, error } = await sb.from("leads").select("*").limit(2000);
    if (error) { if (sinTabla(error)) return null; throw error; }
    return data || [];
  },
  async saveLead(id, patch) {
    const { data, error } = await sb.from("leads").upsert({ conversation_id: id, ...patch }, { onConflict: "conversation_id" }).select().single();
    if (error) throw error;
    return data;
  },
  async notes(id) {
    const { data, error } = await sb.from("lead_notas").select("*").eq("conversation_id", id).order("creado_en", { ascending: false }).limit(200);
    if (error) throw error;
    return data || [];
  },
  async addNote(id, tipo, texto) {
    const { data, error } = await sb.from("lead_notas").insert({ conversation_id: id, tipo, texto, autor: state.me }).select().single();
    if (error) throw error;
    return data;
  },
};

/* ============================================================
   ESTADO Y UTILIDADES
   ============================================================ */
const $ = (s) => document.querySelector(s);
const state = {
  convs: new Map(), leads: new Map(), crm: true, view: "chats", filter: "all", net: "all", etapa: "todas",
  openId: null, me: null, q: "", hits: null, hitsFor: "", fichaOpen: false,
};
const isMobile = () => matchMedia("(max-width:860px)").matches;

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function icon(name) { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("class", "i"); const u = document.createElementNS("http://www.w3.org/2000/svg", "use"); u.setAttribute("href", "#i-" + name); s.append(u); return s; }
function initials(n) { if (/^\+?[\d\s-]{7,}$/.test(n || "")) return "#"; return (n || "?").replace(/[^\p{L}\p{N} ]/gu, "").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "#"; }
function time(iso) {
  if (!iso) return "";
  const d = new Date(iso), t = new Date();
  if (d.toDateString() === t.toDateString()) return d.toLocaleTimeString("es-GT", { hour: "numeric", minute: "2-digit" });
  const ayer = new Date(t); ayer.setDate(t.getDate() - 1);
  if (d.toDateString() === ayer.toDateString()) return "ayer";
  return d.toLocaleDateString("es-GT", { day: "numeric", month: "short" });
}
function fechaLarga(iso) { return new Date(iso).toLocaleString("es-GT", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }); }
const q2 = (n) => "Q" + Number(n || 0).toLocaleString("es-GT", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

// Teléfonos: código de país + número local, con grupos legibles
const PAISES = [["1", 10], ["502", 8], ["503", 8], ["504", 8], ["505", 8], ["506", 8], ["507", 8], ["521", 10], ["52", 10], ["57", 10], ["51", 9], ["56", 9], ["593", 9], ["58", 10], ["54", 10], ["55", 11], ["34", 9], ["44", 10], ["49", 11], ["33", 9], ["39", 10], ["91", 10]];
function fmtPhone(d) {
  d = String(d || "").replace(/\D/g, "");
  for (const [cc, n] of PAISES) {
    if (d.startsWith(cc) && d.length === cc.length + n) {
      const r = d.slice(cc.length);
      const local = n === 8 ? r.replace(/(\d{4})(\d{4})/, "$1 $2") : n === 10 ? r.replace(/(\d{3})(\d{3})(\d{4})/, "$1 $2 $3") : r.replace(/(\d{3})(?=\d)/g, "$1 ");
      return `+${cc} ${local}`;
    }
  }
  return d ? "+" + d : "";
}
function handle(c) {
  if (c.channel === "whatsapp" && /^\d{8,}$/.test(c.external_id || "")) return fmtPhone(c.external_id);
  if (c.channel === "instagram" && c.username) return "@" + c.username;
  return "";
}
function displayName(c) {
  const n = (c.contact_name || "").trim();
  if (!n || /^\+?[\d\s-]{7,}$/.test(n)) return handle(c) || n || "Sin nombre";
  return n;
}
function colorDe(s) { let h = 0; for (const ch of s || "") h = (h * 31 + ch.codePointAt(0)) % 360; return h; }
function avatar(c) {
  const a = el("div", "avatar", c.avatar_url ? "" : initials(displayName(c)));
  if (c.avatar_url) a.style.backgroundImage = `url("${encodeURI(c.avatar_url)}")`;
  else { const h = colorDe(c.external_id || c.id); a.style.background = `linear-gradient(135deg,hsl(${h} 45% 42%),hsl(${(h + 40) % 360} 50% 28%))`; }
  a.append(el("span", "chan " + c.channel, CH[c.channel]?.[0]));
  return a;
}
const RARO = /^\[(unsupported|unknown|reaction|ephemeral)\]$/i;
function textoVisible(t) {
  if (!t) return "";
  if (RARO.test(t.trim())) return "Mensaje no compatible (reacción, encuesta u otro tipo)";
  return t;
}

// Búsqueda sin acentos: devuelve [inicio, fin] en el texto original o null
function normChar(ch) { return (ch.normalize("NFD").replace(/\p{M}/gu, "") || ch).toLowerCase(); }
function norm(s) { return [...(s || "")].map(normChar).join(""); }
function buscarEn(texto, q) {
  if (!texto || !q) return null;
  let n = "", mapa = [], i = 0;
  for (const cp of texto) { const k = normChar(cp); for (let j = 0; j < k.length; j++) mapa.push([i, i + cp.length]); n += k; i += cp.length; }
  const at = n.indexOf(norm(q));
  if (at < 0) return null;
  return [mapa[at][0], mapa[at + norm(q).length - 1][1]];
}
function resaltar(texto, q, recorte) {
  const caja = document.createDocumentFragment();
  let t = texto || "", r = buscarEn(t, q);
  if (r && recorte && t.length > recorte) {
    const ini = Math.max(0, r[0] - Math.floor(recorte / 3));
    t = (ini ? "…" : "") + t.slice(ini, ini + recorte) + (ini + recorte < texto.length ? "…" : "");
    r = buscarEn(t, q);
  }
  if (!r) { caja.append(t); return caja; }
  caja.append(t.slice(0, r[0]), el("mark", null, t.slice(r[0], r[1])), t.slice(r[1]));
  return caja;
}
function coincide(c, q) {
  if (!q) return true;
  const L = state.leads.get(c.id);
  const campos = [displayName(c), c.contact_name, c.username, c.last_message, L?.negocio, L?.rubro, (L?.etiquetas || []).join(" ")];
  if (campos.some((x) => buscarEn(x || "", q))) return true;
  const dig = q.replace(/\D/g, "");
  return dig.length >= 3 && (c.external_id || "").includes(dig);
}

function dueInfo(L) {
  if (!L?.seguimiento || !ACTIVA(L.etapa)) return null;
  const d = new Date(L.seguimiento), hoy = new Date(), fin = new Date(); fin.setHours(23, 59, 59, 999);
  if (d < hoy) return { cls: "due", txt: "Seguimiento vencido" };
  if (d <= fin) return { cls: "today", txt: "Hoy " + d.toLocaleTimeString("es-GT", { hour: "numeric", minute: "2-digit" }) };
  return { cls: "stage", txt: "📅 " + d.toLocaleDateString("es-GT", { day: "numeric", month: "short" }) };
}

/* ============================================================
   LISTA
   ============================================================ */
function renderChips() {
  const activos = [...state.convs.values()].filter((c) => c.status !== "closed");
  const nets = $("#nets"); nets.replaceChildren();
  for (const n of ["all", ...NET_ORDER]) {
    const cuantos = activos.filter((c) => n === "all" || c.channel === n);
    const alertas = cuantos.filter((c) => c.status === "needs_human").length;
    const b = el("button", state.net === n ? "on" : "");
    b.append(el("span", "dot " + n), n === "all" ? "Todas" : CH[n][1], el("span", "n", cuantos.length || "0"));
    if (alertas) b.append(el("span", "count", alertas));
    b.onclick = () => { state.net = n; renderList(); };
    nets.append(b);
  }
  const f = $("#filters"); f.replaceChildren();
  if (state.view === "chats") {
    const alert = activos.filter((c) => c.status === "needs_human" && (state.net === "all" || c.channel === state.net)).length;
    for (const [id, txt] of [["all", "Abiertos"], ["needs_human", "Piden persona"], ["human", "Atendiendo"], ["bot", "Bot"], ["closed", "Cerrados"]]) {
      const b = el("button", state.filter === id ? "on" : "", txt);
      if (id === "needs_human" && alert) b.append(el("span", "count", alert));
      b.onclick = () => { state.filter = id; renderList(); };
      f.append(b);
    }
  } else {
    const leads = [...state.leads.values()].filter((L) => state.convs.has(L.conversation_id));
    const due = leads.filter((L) => ["due", "today"].includes(dueInfo(L)?.cls)).length;
    const add = (id, txt, n, color) => {
      const b = el("button", state.etapa === id ? "on" : "");
      if (color) { const d = el("span", "dot"); d.style.background = color; b.append(d); }
      b.append(txt, el("span", "n", n));
      b.onclick = () => { state.etapa = id; renderList(); };
      f.append(b);
    };
    add("todas", "Activos", leads.filter((L) => ACTIVA(L.etapa)).length);
    add("seguimiento", "Seguimiento hoy", due, "#f06a4b");
    for (const [id, nombre, color] of ETAPAS) add(id, nombre, leads.filter((L) => L.etapa === id).length, color);
  }
}

function renderList() {
  renderChips();
  const list = $("#list"); list.replaceChildren();
  const all = [...state.convs.values()].sort((a, b) =>
    (b.status === "needs_human") - (a.status === "needs_human") || (b.last_message_at || "").localeCompare(a.last_message_at || ""));
  const enRed = (c) => state.net === "all" || c.channel === state.net;

  // contadores de las pestañas
  const alerts = all.filter((c) => c.status === "needs_human").length;
  $("#tabAlert").hidden = !alerts; $("#tabAlert").textContent = alerts;
  const due = [...state.leads.values()].filter((L) => state.convs.has(L.conversation_id) && ["due", "today"].includes(dueInfo(L)?.cls)).length;
  $("#tabDue").hidden = !due; $("#tabDue").textContent = due;
  document.title = (alerts ? `(${alerts}) ` : "") + "Bandeja KNOVA";
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.v === state.view));

  if (state.view === "leads") return renderLeads(list, all.filter(enRed));

  if (state.q) {
    const rows = all.filter((c) => enRed(c) && coincide(c, state.q));
    if (rows.length) { list.append(seccion("Conversaciones", rows.length)); rows.forEach((c) => list.append(convRow(c))); }
    renderHits(list, rows.length);
    return;
  }
  const byStatus = (c) => state.filter === "all" ? c.status !== "closed" : c.status === state.filter;
  const nets = state.net === "all" ? NET_ORDER : [state.net];
  let shown = 0;
  for (const n of nets) {
    const rows = all.filter((c) => c.channel === n && byStatus(c));
    if (!rows.length) continue;
    shown += rows.length;
    if (state.net === "all") { const s = seccion(CH[n][1], rows.length); s.prepend(el("i", "dot " + n)); list.append(s); }
    rows.forEach((c) => list.append(convRow(c)));
  }
  if (!shown) list.append(vacio(state.filter === "all" ? "Todo al día" : "Nada por aquí", state.net === "all" ? "No hay conversaciones en esta lista." : `Nadie te ha escrito por ${CH[state.net][1]} todavía.`));
}
function seccion(txt, n) { const s = el("div", "section", txt); if (n != null) s.append(el("span", "", n)); return s; }
function vacio(t, d) { const e = el("div", "empty"); e.append(el("b", null, t), d); return e; }

function renderHits(list, nConvs) {
  const q = state.q;
  if (norm(q).length < 3) { if (!nConvs) list.append(vacio("Sin resultados", "Escribe al menos 3 letras para buscar también dentro de los mensajes.")); return; }
  if (state.hitsFor !== q) { list.append(el("div", "loading", "Buscando en los mensajes…")); return; }
  const hits = (state.hits || []).filter((m) => { const c = state.convs.get(m.conversation_id); return !c || state.net === "all" || c.channel === state.net; });
  if (!hits.length) { if (!nConvs) list.append(vacio("Sin resultados", `No encontramos “${q}” en nombres ni en mensajes.`)); return; }
  list.append(seccion("En mensajes", hits.length));
  for (const m of hits) {
    const c = state.convs.get(m.conversation_id);
    const h = el("div", "hit");
    const r = el("div", "c-row");
    r.append(el("div", "c-name", c ? displayName(c) : "Conversación"), el("div", "c-time", time(m.created_at)));
    const p = el("p"); p.append((m.sender === "customer" ? "" : m.sender === "bot" ? "IA: " : "Equipo: "), resaltar(m.body, q, 110));
    h.append(r, p);
    h.onclick = () => openChat(m.conversation_id, { msgId: m.id });
    list.append(h);
  }
}

function renderLeads(list, convs) {
  if (!state.crm) {
    list.append(vacio("El CRM aún no está activado", "Falta crear sus tablas en la base de la bandeja. Pídele a Claude que aplique el SQL del CRM."));
    return;
  }
  const ids = new Set(convs.map((c) => c.id));
  let leads = [...state.leads.values()].filter((L) => ids.has(L.conversation_id));
  const activos = leads.filter((L) => ACTIVA(L.etapa));
  const mes = new Date(); mes.setDate(1); mes.setHours(0, 0, 0, 0);
  const st = el("div", "stats");
  const stat = (v, t, cls) => { const s = el("div", "stat " + (cls || "")); s.append(el("b", null, v), el("span", null, t)); st.append(s); };
  stat(activos.length, "activos");
  stat(q2(activos.reduce((s, L) => s + Number(L.valor || 0), 0)), "en juego", "gold");
  stat(leads.filter((L) => L.etapa === "ganado" && new Date(L.actualizado_en) >= mes).length, "ganados este mes");
  list.append(st);

  if (state.q) leads = leads.filter((L) => coincide(state.convs.get(L.conversation_id), state.q));
  const fila = (L) => convRow(state.convs.get(L.conversation_id), { lead: true });
  const porFecha = (a, b) => (a.seguimiento || "9").localeCompare(b.seguimiento || "9") || (b.actualizado_en || "").localeCompare(a.actualizado_en || "");

  if (!leads.length) {
    list.append(vacio("Sin prospectos todavía", state.q ? "Ningún prospecto coincide con la búsqueda." : "Abre un chat y toca “Ficha” para darle seguimiento a un cliente potencial."));
    return;
  }
  if (state.etapa === "seguimiento") {
    const due = leads.filter((L) => ["due", "today"].includes(dueInfo(L)?.cls)).sort(porFecha);
    if (!due.length) list.append(vacio("Nada pendiente hoy", "No tienes seguimientos vencidos ni para hoy."));
    else { list.append(seccion("Seguimiento pendiente", due.length)); due.forEach((L) => list.append(fila(L))); }
    return;
  }
  if (state.etapa !== "todas") {
    const rows = leads.filter((L) => L.etapa === state.etapa).sort(porFecha);
    list.append(seccion(ETAPA[state.etapa].nombre, rows.length));
    rows.forEach((L) => list.append(fila(L)));
    if (!rows.length) list.append(vacio("Vacío", "No hay prospectos en esta etapa."));
    return;
  }
  const due = activos.filter((L) => leads.includes(L) && ["due", "today"].includes(dueInfo(L)?.cls)).sort(porFecha);
  if (due.length) { list.append(seccion("⏰ Seguimiento pendiente", due.length)); due.forEach((L) => list.append(fila(L))); }
  for (const [id, nombre, color] of ETAPAS) {
    if (!ACTIVA(id)) continue;
    const rows = leads.filter((L) => L.etapa === id && !due.includes(L)).sort(porFecha);
    if (!rows.length) continue;
    const s = seccion(nombre, rows.length); const d = el("i", "dot"); d.style.background = color; s.prepend(d);
    list.append(s); rows.forEach((L) => list.append(fila(L)));
  }
}

function convRow(c, opt = {}) {
  const L = state.leads.get(c.id);
  const row = el("div", "conv" + (c.id === state.openId ? " active" : "") + (c.status === "needs_human" ? " alert" : ""));
  row.onclick = () => openChat(c.id, { ficha: opt.lead && !isMobile() });
  const main = el("div", "c-main");
  const r1 = el("div", "c-row");
  const name = el("div", "c-name"); name.append(state.q ? resaltar(displayName(c), state.q) : displayName(c));
  const nuevo = c.unread && c.id !== state.openId;
  r1.append(name, el("div", "c-time" + (nuevo ? " new" : ""), time(c.last_message_at)));
  const r2 = el("div", "c-row");
  const last = el("div", "c-last");
  const lt = textoVisible(c.last_message);
  if (opt.lead && L?.negocio) last.append(L.negocio + " · ");
  last.append(state.q ? resaltar(lt, state.q, 60) : lt);
  r2.append(last);
  if (nuevo) r2.append(el("span", "unread", c.unread));
  const r3 = el("div", "c-tags");
  if (c.status !== "bot" || !opt.lead) r3.append(el("span", "pill " + c.status, STATUS[c.status]));
  if (L) {
    const p = el("span", "pill stage", ETAPA[L.etapa]?.nombre || L.etapa); p.style.color = ETAPA[L.etapa]?.color; r3.append(p);
    if (opt.lead && Number(L.valor)) r3.append(el("span", "pill stage", q2(L.valor)));
    const d = dueInfo(L); if (d) r3.append(el("span", "pill " + d.cls, d.txt));
  }
  const h = handle(c);
  if (h && h !== displayName(c) && !opt.lead) r3.append(el("span", "pill closed", h));
  main.append(r1, r2, r3);
  row.append(avatar(c), main);
  return row;
}

$("#tabs").onclick = (e) => {
  const b = e.target.closest("button"); if (!b) return;
  state.view = b.dataset.v; renderList(); $("#list").scrollTop = 0;
};

let buscaT;
$("#q").addEventListener("input", (e) => {
  state.q = e.target.value.trim();
  $("#qClear").hidden = !state.q;
  renderList();
  clearTimeout(buscaT);
  if (norm(state.q).length >= 3 && state.view === "chats") buscaT = setTimeout(buscarMensajes, 350);
});
async function buscarMensajes() {
  const q = state.q;
  try { const r = await store.searchMessages(q); if (q !== state.q) return; state.hits = r; }
  catch (err) { state.hits = []; console.warn("búsqueda", err); }
  state.hitsFor = q; renderList();
}
$("#qClear").onclick = () => { $("#q").value = ""; state.q = ""; $("#qClear").hidden = true; renderList(); };

/* ============================================================
   CHAT
   ============================================================ */
async function openChat(id, opt = {}) {
  let c = state.convs.get(id);
  if (!c) { c = await store.conversation(id).catch(() => null); if (!c) return toast("No encontrada", "Esa conversación ya no existe.", null); state.convs.set(id, c); }
  const yaAbierto = state.openId === id && document.body.classList.contains("open");
  state.openId = id;
  if (!SOLO) {
    if (isMobile() && !history.state?.chat) history.pushState({ chat: id }, "", "?c=" + id);
    else history.replaceState({ chat: id }, "", "?c=" + id);
  }
  document.body.classList.add("open");
  $("#chatEmpty").style.display = "none";
  $("#chat").style.display = "flex";
  renderHead(); renderList();
  if (opt.ficha) openFicha();
  else if (state.fichaOpen && !isMobile()) renderFicha();
  if (!yaAbierto || opt.msgId) await cargarMensajes(id, opt.msgId);
  if (c.unread) store.update(id, { unread: 0 }).catch(() => {});
  if (!isMobile() && !opt.msgId) $("#text").focus({ preventScroll: true });
}

async function cargarMensajes(id, msgId) {
  const box = $("#msgs");
  let msgs;
  try { msgs = await store.messages(id); }
  catch (err) { box.replaceChildren(vacio("No se pudieron cargar los mensajes", "Revisa tu conexión y vuelve a abrir el chat.")); return; }
  if (state.openId !== id) return;
  box.replaceChildren(); delete box.dataset.lastDay;
  msgs.forEach(addBubble);
  if (msgId) {
    const b = box.querySelector(`[data-mid="${CSS.escape(msgId)}"]`);
    if (b) { b.scrollIntoView({ block: "center" }); b.classList.add("flash"); return; }
  }
  scrollDown(true);
}

function closeChat() {
  if (!SOLO && history.state?.chat && isMobile()) { history.back(); return; }
  uiCloseChat();
}
function uiCloseChat() {
  uiCloseFicha();
  document.body.classList.remove("open"); state.openId = null;
  $("#chat").style.display = "none"; $("#chatEmpty").style.display = "";
  if (!SOLO && location.search) history.replaceState(null, "", location.pathname);
  renderList();
}
$("#back").onclick = closeChat;

function renderHead() {
  const c = state.convs.get(state.openId); if (!c) return;
  const L = state.leads.get(c.id);
  $("#hAvatar").replaceWith(Object.assign(avatar(c), { id: "hAvatar" }));
  $("#hName").textContent = displayName(c);
  const h = handle(c);
  $("#hSub").textContent = [CH[c.channel]?.[1] + (h && h !== displayName(c) ? " " + h : ""), STATUS[c.status], c.assigned_to].filter(Boolean).join(" · ");
  $("#banner").style.display = c.status === "needs_human" ? "flex" : "none";

  const acts = $("#actions"); acts.replaceChildren();
  const btn = (label, ic, fn, cls) => { const b = el("button", "act " + (cls || "")); b.append(icon(ic), label); b.onclick = fn; acts.append(b); };
  btn(L ? "Ficha · " + (ETAPA[L.etapa]?.nombre || "") : "Ficha", "card", () => (state.fichaOpen ? closeFicha() : openFicha()), state.fichaOpen ? "on" : "");
  if (c.status !== "human") btn("Tomar", "hand", () => take(c.id), c.status === "needs_human" ? "primary" : "");
  if (c.status !== "bot" && c.status !== "closed") btn("Al bot", "bot", () => cambiar(c.id, { status: "bot", bot_enabled: true, assigned_to: null }, "Chat devuelto al bot"));
  if (c.status !== "closed") btn("Cerrar", "check", () => cambiar(c.id, { status: "closed", bot_enabled: true, assigned_to: null, unread: 0 }, "Conversación cerrada"));

  $("#hint").textContent = c.bot_enabled
    ? "🤖 El bot está respondiendo. Si escribes, tomas el chat y el bot se pausa."
    : c.status === "closed" ? "Conversación cerrada. Si el cliente vuelve a escribir, la atiende el bot."
    : c.status === "needs_human" ? "⏳ Esperando a una persona. El bot está pausado: tómalo o respóndele directo."
    : "✋ Tú tienes este chat. El bot está pausado.";
}
$("#hWho").onclick = () => (state.fichaOpen ? closeFicha() : openFicha());

async function cambiar(id, patch, ok) {
  const c = state.convs.get(id);
  const antes = { ...c };
  Object.assign(c, patch); renderHead(); renderList();   // se ve al instante; si falla, se regresa
  try { await store.update(id, patch); if (ok) toast(ok, "", null, "ok"); }
  catch (err) { state.convs.set(id, antes); renderHead(); renderList(); toast("No se pudo guardar", err.message, null); }
}
function take(id) { cambiar(id, { status: "human", bot_enabled: false, assigned_to: state.me }, "Tomaste el chat"); }
$("#takeBtn").onclick = () => take(state.openId);

function addBubble(m) {
  const box = $("#msgs");
  const day = new Date(m.created_at).toDateString();
  if (box.dataset.lastDay !== day) {
    box.dataset.lastDay = day;
    box.append(el("div", "day", new Date(m.created_at).toLocaleDateString("es-GT", { weekday: "long", day: "numeric", month: "long" })));
  }
  if (m.sender === "system") { const s = el("div", "m system", m.body); s.dataset.mid = m.id; box.append(s); return; }
  let body = m.body || "";
  const raro = RARO.test(body.trim());
  const b = el("div", "m " + m.direction + (m.sender === "bot" ? " bot" : "") + (raro ? " raro" : ""));
  b.dataset.mid = m.id;
  if (m.sender === "bot") b.append(el("span", "tag", "IA"));
  if (m.sender === "agent") b.append(el("span", "tag", "Equipo"));
  if (raro) body = "Mensaje que WhatsApp no deja ver aquí (reacción, encuesta u otro tipo). Si hace falta, pídele que lo escriba.";
  if (Array.isArray(m.media) && m.media.length) {
    m.media.forEach((x) => b.append(mediaEl(x)));
    body = body.replace(/^\[(foto|video|nota de voz|documento|sticker|adjunto)(:[^\]]*)?\]\s*/i, "");
  }
  if (body) b.append(document.createTextNode(body));
  b.append(el("small", "", new Date(m.created_at).toLocaleTimeString("es-GT", { hour: "numeric", minute: "2-digit" })));
  box.append(b);
}
function mediaEl(x) {
  const tipo = x.tipo === "sticker" ? "image" : x.tipo;
  const nombre = x.nombre || ({ image: "Foto", video: "Video", audio: "Nota de voz", document: "Documento" })[tipo] || "Archivo";
  const caja = el(tipo === "document" ? "a" : "div", "media");
  if (tipo === "document") { caja.textContent = "📄 " + nombre; caja.target = "_blank"; caja.rel = "noopener"; }
  else caja.textContent = "Cargando " + nombre.toLowerCase() + "…";
  const falla = () => { caja.className = "media fallo"; caja.textContent = `No se pudo cargar ${nombre.toLowerCase()}.`; caja.removeAttribute("href"); };
  if (!x.ruta) { falla(); return caja; }
  store.mediaUrl(x.ruta).then((url) => {
    if (tipo === "document") { caja.href = url; return; }
    let m;
    if (tipo === "image") {
      m = document.createElement("img"); m.alt = nombre; m.loading = "lazy";
      m.onclick = () => window.open(url, "_blank", "noopener");
      m.onload = () => scrollDown();
    } else if (tipo === "video") { m = document.createElement("video"); m.controls = true; m.preload = "metadata"; m.playsInline = true; }
    else if (tipo === "audio") { m = document.createElement("audio"); m.controls = true; m.preload = "metadata"; }
    else { const a = el("a", "media", "📎 " + nombre); a.href = url; a.target = "_blank"; a.rel = "noopener"; caja.replaceWith(a); return; }
    m.onerror = falla; m.src = url; caja.replaceChildren(m);
  }).catch(falla);
  return caja;
}
function scrollDown(force) {
  const box = $("#msgs");
  if (force || box.scrollHeight - box.scrollTop - box.clientHeight < 160) box.scrollTop = box.scrollHeight;
}

$("#composer").onsubmit = async (e) => {
  e.preventDefault();
  const t = $("#text"), text = t.value.trim();
  if (!text || !state.openId) return;
  const btn = $("#sendBtn"); btn.disabled = true;
  t.value = ""; t.style.height = "";
  const id = state.openId;
  try {
    await store.send(id, text);
    // Si el tiempo real se cortó, el mensaje igual aparece
    setTimeout(async () => {
      if (state.openId !== id) return;
      const ult = [...document.querySelectorAll("#msgs .m.out")].at(-1);
      if (!ult || !ult.textContent.includes(text.slice(0, 40))) {
        await cargarMensajes(id);
        const c = await store.conversation(id).catch(() => null); if (c) onConv(c);
      }
    }, 1500);
  }
  catch (err) {
    t.value = text;
    toast("No se pudo enviar", /24|template|window|131047/i.test(err.message) ? "Pasaron más de 24 h: WhatsApp exige una plantilla aprobada." : err.message, null);
  } finally { btn.disabled = false; }
};
$("#text").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !isMobile()) { e.preventDefault(); $("#composer").requestSubmit(); }
});
$("#text").addEventListener("input", (e) => { e.target.style.height = ""; e.target.style.height = Math.min(e.target.scrollHeight, 140) + "px"; });

$("#popout").onclick = () => {
  const id = state.openId; if (!id) return;
  window.open(`${location.pathname}?c=${id}&solo=1`, "chat-" + id, "width=440,height=760");
};

/* ============================================================
   FICHA (CRM)
   ============================================================ */
function openFicha() {
  if (!state.openId) return;
  if (isMobile() && !SOLO && !history.state?.ficha) history.pushState({ chat: state.openId, ficha: true }, "", location.search);
  state.fichaOpen = true; $("#app").classList.add("ficha-on");
  renderFicha(); renderHead();
}
function closeFicha() {
  if (isMobile() && !SOLO && history.state?.ficha) { history.back(); return; }
  uiCloseFicha();
}
function uiCloseFicha() {
  if (!state.fichaOpen) return;
  state.fichaOpen = false; $("#app").classList.remove("ficha-on");
  if (state.openId) renderHead();
}
$("#fichaClose").onclick = closeFicha;

const aLocal = (iso) => { if (!iso) return ""; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

async function renderFicha() {
  const id = state.openId, c = state.convs.get(id); if (!c) return;
  const body = $("#fBody"); body.replaceChildren();
  // contacto
  const top = el("div", "f-card");
  const r = el("div", "c-row"); r.style.gap = "12px";
  const info = el("div", "c-main"); info.append(el("b", null, displayName(c)), el("span", "c-last", [CH[c.channel][1], handle(c)].filter(Boolean).join(" · ")));
  r.append(avatar(c), info); top.append(r);
  body.append(top);
  if (!state.crm) { body.append(Object.assign(el("div", "aviso"), { textContent: "El CRM aún no está activado: faltan sus tablas en la base de la bandeja. Pídele a Claude que aplique el SQL del CRM y aquí podrás guardar etapa, seguimiento y notas." })); return; }

  const L = state.leads.get(id) || { etapa: "nuevo" };
  const nuevo = !state.leads.has(id);

  // etapa
  const cEt = el("div", "f-card"); cEt.append(el("h4", null, nuevo ? "Agregar a prospectos · etapa" : "Etapa"));
  const st = el("div", "stages");
  for (const [eid, nombre, color] of ETAPAS) {
    const b = el("button", !nuevo && L.etapa === eid ? "on" : "", nombre);
    if (!nuevo && L.etapa === eid) b.style.background = color;
    b.onclick = async () => {
      if (!nuevo && L.etapa === eid) return;
      await guardarLead(id, { etapa: eid }, nuevo ? `Agregado a prospectos (${nombre})` : `Etapa: ${ETAPA[L.etapa]?.nombre} → ${nombre}`, "etapa");
    };
    st.append(b);
  }
  cEt.append(st); body.append(cEt);

  // datos
  const cD = el("div", "f-card"); cD.append(el("h4", null, "Datos del prospecto"));
  const g = el("div", "f-grid");
  const campo = (lbl, input, full) => { const l = el("label", "f" + (full ? " full" : "")); l.append(lbl, input); g.append(l); return input; };
  const iNeg = campo("Negocio", Object.assign(el("input"), { value: L.negocio || "", placeholder: "Ej. Panadería La Espiga" }), true);
  const iRub = campo("Rubro", el("select"));
  iRub.append(new Option("Sin definir", ""), ...RUBROS.map((x) => new Option(x, x))); iRub.value = L.rubro || "";
  const iPlan = campo("Plan de interés", el("select"));
  iPlan.append(...PLANES.map(([v, t]) => new Option(t, v))); iPlan.value = L.plan || "";
  const iVal = campo("Valor estimado (Q)", Object.assign(el("input"), { type: "number", min: 0, step: "0.01", inputMode: "decimal", value: L.valor ?? "", placeholder: "0" }));
  const iTag = campo("Etiquetas", Object.assign(el("input"), { value: (L.etiquetas || []).join(", "), placeholder: "referido, urgente" }));
  const iSeg = campo("Próximo seguimiento", Object.assign(el("input"), { type: "datetime-local", value: aLocal(L.seguimiento) }), true);
  const qd = el("div", "quickdates"); qd.style.gridColumn = "1/-1";
  const pon = (dias, hora) => { const d = new Date(); d.setDate(d.getDate() + dias); d.setHours(hora, 0, 0, 0); iSeg.value = aLocal(d.toISOString()); };
  for (const [t, fn] of [["Hoy 5 pm", () => pon(0, 17)], ["Mañana 9 am", () => pon(1, 9)], ["En 3 días", () => pon(3, 9)], ["En 1 semana", () => pon(7, 9)], ["Quitar", () => { iSeg.value = ""; }]]) {
    const b = el("button", null, t); b.type = "button"; b.onclick = fn; qd.append(b);
  }
  g.append(qd); cD.append(g);
  const fs = el("div", "f-save"); const bS = el("button", "btn-gold", nuevo ? "Guardar y agregar a prospectos" : "Guardar cambios"); const ok = el("small");
  fs.append(bS, ok); cD.append(fs);
  bS.onclick = async () => {
    const seg = iSeg.value ? new Date(iSeg.value).toISOString() : null;
    const patch = {
      negocio: iNeg.value.trim() || null, rubro: iRub.value || null, plan: iPlan.value || null,
      valor: iVal.value === "" ? null : Number(iVal.value), seguimiento: seg,
      etiquetas: iTag.value.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 12),
    };
    if (nuevo) patch.etapa = "nuevo";
    const cambioSeg = (L.seguimiento || null) !== seg && !(L.seguimiento && seg && new Date(L.seguimiento).getTime() === new Date(seg).getTime());
    bS.disabled = true;
    await guardarLead(id, patch, nuevo ? "Agregado a prospectos" : cambioSeg ? (seg ? "Seguimiento: " + fechaLarga(seg) : "Seguimiento quitado") : null, nuevo ? "etapa" : "seguimiento");
    bS.disabled = false;
  };
  body.append(cD);

  // notas
  const cN = el("div", "f-card"); cN.append(el("h4", null, "Notas y actividad"));
  const add = el("div", "addnote"); const ta = el("textarea"); ta.placeholder = "Escribe una nota (qué pidió, qué le ofreciste…)"; ta.rows = 2;
  const bN = el("button", null, "Agregar"); add.append(ta, bN); cN.append(add);
  const lista = el("div", "notes"); lista.append(el("div", "loading", "Cargando notas…")); cN.append(lista);
  bN.onclick = async () => {
    const t = ta.value.trim(); if (!t) return;
    bN.disabled = true;
    try {
      if (!state.leads.has(id)) state.leads.set(id, await store.saveLead(id, { etapa: "nuevo" }));
      await store.addNote(id, "nota", t); ta.value = ""; pintarNotas(lista, id);
      renderList(); renderHead();
    } catch (err) { toast("No se pudo guardar la nota", err.message, null); }
    bN.disabled = false;
  };
  body.append(cN);
  pintarNotas(lista, id);
}

async function pintarNotas(lista, id) {
  if (!state.leads.has(id)) { lista.replaceChildren(el("div", "loading", "Aún no hay notas.")); return; }
  try {
    const ns = await store.notes(id);
    if (state.openId !== id) return;
    lista.replaceChildren(...(ns.length ? ns.map((n) => { const d = el("div", "note " + n.tipo, n.texto); d.append(el("small", null, `${fechaLarga(n.creado_en)}${n.autor ? " · " + n.autor : ""}`)); return d; }) : [el("div", "loading", "Aún no hay notas.")]));
  } catch (err) { lista.replaceChildren(el("div", "loading", "No se pudieron cargar las notas.")); }
}

async function guardarLead(id, patch, nota, tipo) {
  try {
    const L = await store.saveLead(id, patch);
    state.leads.set(id, L);
    if (nota) await store.addNote(id, tipo || "nota", nota).catch(() => {});
    toast("Ficha guardada", "", null, "ok");
    if (state.openId === id) { renderFicha(); renderHead(); }
    renderList();
  } catch (err) { toast("No se pudo guardar la ficha", err.message, null); }
}

/* ============================================================
   ATRÁS DE ANDROID / NAVEGADOR
   ============================================================ */
window.addEventListener("popstate", () => {
  const s = history.state || {};
  if (state.fichaOpen && !s.ficha && isMobile()) uiCloseFicha();
  if (!s.chat && state.openId && isMobile()) uiCloseChat();
});

/* ============================================================
   AVISOS
   ============================================================ */
let audioCtx;
function beep() {
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    [880, 1175].forEach((f, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = f; o.connect(g); g.connect(audioCtx.destination);
      const t = audioCtx.currentTime + i * 0.18;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o.start(t); o.stop(t + 0.17);
    });
  } catch {}
}
function toast(title, body, convId, tipo) {
  const t = el("div", "toast" + (tipo ? " " + tipo : "")); t.append(el("b", "", title)); if (body) t.append(el("span", "", body));
  t.onclick = () => { if (convId) { window.focus(); openChat(convId); } t.remove(); };
  $("#toasts").append(t); setTimeout(() => t.remove(), tipo === "ok" ? 2500 : 8000);
}
function notifyHandoff(c) {
  if (SOLO) return;
  const name = displayName(c);
  beep();
  toast("🔔 Quiere hablar con alguien", `${name} · ${CH[c.channel]?.[1]}`, c.id);
  if ("Notification" in window && Notification.permission === "granted") {
    try { const n = new Notification("🔔 Quiere hablar con alguien", { body: `${name} por ${CH[c.channel]?.[1]}: “${textoVisible(c.last_message)}”`, tag: c.id }); n.onclick = () => { window.focus(); openChat(c.id); n.close(); }; } catch {}
  }
}
if (!("Notification" in window)) $("#bellBtn").hidden = true;
$("#bellBtn").onclick = async () => {
  const p = await Notification.requestPermission();
  toast("Notificaciones", p === "granted" ? "Activadas ✓" : "No se dieron permisos.", null, p === "granted" ? "ok" : "");
  beep();
};
$("#logoutBtn").onclick = async () => { await sb.auth.signOut().catch(() => {}); location.replace(location.pathname); };

/* ============================================================
   TIEMPO REAL Y RECONEXIÓN
   ============================================================ */
function onConv(c) {
  const prev = state.convs.get(c.id);
  state.convs.set(c.id, { ...prev, ...c });
  if (c.status === "needs_human" && prev && prev.status !== "needs_human") notifyHandoff(state.convs.get(c.id));
  if (c.id === state.openId) {
    renderHead();
    if (c.unread && document.visibilityState === "visible") store.update(c.id, { unread: 0 }).catch(() => {});
  }
  renderList();
}
function onMsg(m) {
  if (m.conversation_id !== state.openId) return;
  if (document.querySelector(`[data-mid="${CSS.escape(String(m.id))}"]`)) return;
  addBubble(m); scrollDown();
}
let canal, canalCrm, reintento;
function suscribir() {
  if (canal) sb.removeChannel(canal);
  canal = sb.channel("bandeja-" + Date.now())
    .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, (p) => p.new?.id && onConv(p.new))
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, (p) => onMsg(p.new))
    .subscribe((s) => { if (s === "CHANNEL_ERROR" || s === "TIMED_OUT") { clearTimeout(reintento); reintento = setTimeout(() => refrescar(true), 4000); } });
  if (canalCrm) sb.removeChannel(canalCrm);
  canalCrm = null;
  if (state.crm) canalCrm = sb.channel("crm-" + Date.now())
    .on("postgres_changes", { event: "*", schema: "public", table: "leads" }, (p) => {
      if (p.eventType === "DELETE") state.leads.delete(p.old?.conversation_id);
      else if (p.new?.conversation_id) state.leads.set(p.new.conversation_id, p.new);
      renderList(); if (state.openId) renderHead();
    }).subscribe();
}
async function cargarTodo() {
  const [convs, leads] = await Promise.all([store.conversations(), store.leads().catch(() => null)]);
  state.convs = new Map(convs.map((c) => [c.id, c]));
  state.crm = leads !== null;
  state.leads = new Map((leads || []).map((L) => [L.conversation_id, L]));
}
async function refrescar(resuscribir) {
  try {
    await cargarTodo();
    if (resuscribir) suscribir();
    renderList();
    if (state.openId) { renderHead(); await cargarMensajes(state.openId); if (state.fichaOpen) renderFicha(); }
  } catch (err) { console.warn("refrescar", err); }
}
// Al volver a la app (el celular pudo cortar la conexión en segundo plano), se pone al día
let ocultoDesde = 0;
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") { ocultoDesde = Date.now(); return; }
  if (ocultoDesde && Date.now() - ocultoDesde > 15000) refrescar(true);
});
window.addEventListener("online", () => refrescar(true));

/* ============================================================
   ARRANQUE
   ============================================================ */
async function start() {
  $("#login").style.display = "none";
  state.me = await store.me();
  try { await cargarTodo(); }
  catch (err) { $("#list").replaceChildren(vacio("No se pudo cargar la bandeja", err.message)); return; }
  suscribir();
  renderList();
  const id = params.get("c");
  if (id) {
    if (isMobile() && !SOLO) history.replaceState(null, "", location.pathname);
    openChat(id);
  } else if (SOLO) $("#chatEmpty").textContent = "Conversación no encontrada.";
}

(async () => {
  if (RECOVERY) {
    await new Promise((r) => setTimeout(r, 600));
    if (await store.session()) {
      $("#login").style.display = "grid"; $("#loginForm").hidden = true; $("#newPassForm").hidden = false;
      $("#newPassForm").onsubmit = async (e) => {
        e.preventDefault(); $("#newPassErr").textContent = "";
        if ($("#newPass").value !== $("#newPass2").value) { $("#newPassErr").textContent = "Las contraseñas no coinciden"; return; }
        const { error } = await sb.auth.updateUser({ password: $("#newPass").value });
        if (error) { $("#newPassErr").textContent = "No se pudo guardar: " + error.message; return; }
        history.replaceState(null, "", location.pathname + location.search);
        start();
      };
      return;
    }
  }
  if (await store.session()) return start();
  $("#forgot").onclick = async (e) => {
    e.preventDefault(); const email = $("#email").value.trim();
    if (!email) { $("#loginErr").textContent = "Escribe tu correo arriba y vuelve a tocar aquí"; return; }
    await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    $("#loginErr").textContent = "Si el correo existe, te llegó un enlace para crear una contraseña nueva";
  };
  $("#login").style.display = "grid";
  $("#loginForm").onsubmit = async (e) => {
    e.preventDefault(); $("#loginErr").textContent = "";
    const b = e.target.querySelector("button"); b.disabled = true;
    try { await store.login($("#email").value, $("#pass").value); start(); }
    catch (err) { $("#loginErr").textContent = "Correo o contraseña incorrectos"; }
    b.disabled = false;
  };
})();
