// Vista de comparar_precios: se dibuja dentro de Claude como MCP App.
import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps";

const root = document.getElementById("app");
const clp = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });
const dinero = (n) => (n == null ? "—" : clp.format(n));
let datos = null;
let diaSel = null;

function el(tag, attrs = {}, ...hijos) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const h of hijos.flat()) if (h != null && h !== false) n.append(h);
  return n;
}

const aFecha = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
const sumaDias = (iso, n) => { const f = aFecha(iso); f.setDate(f.getDate() + n); return f.toDateString(); };

// "Hoy", "Mañana" o "mié 9"
function diaCorto(iso) {
  const hoy = datos?.hoy;
  if (hoy && iso === hoy) return "Hoy";
  if (hoy && aFecha(iso).toDateString() === sumaDias(hoy, 1)) return "Mañana";
  return aFecha(iso).toLocaleDateString("es-CL", { weekday: "short", day: "numeric" }).replace(".", "");
}

function rangoLegible(dias) {
  if (!dias?.length) return null;
  const largo = (iso) => aFecha(iso).toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long" });
  if (dias.length === 1) { const t = largo(dias[0]); return datos?.hoy === dias[0] ? `Hoy, ${t}` : t[0].toUpperCase() + t.slice(1); }
  return `Hasta el ${largo(dias.at(-1))}`;
}

function duracion(min) {
  if (!min) return null;
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`;
}

function abreviaIdioma(i) {
  if (!i) return "";
  const n = i.toLowerCase();
  return n.startsWith("sub") ? "Sub" : n.startsWith("dob") ? "Dob" : i;
}

// "BANCO FALABELLA 2D IMAX" → "Banco Falabella"
function nombrePromo(n) {
  if (!n) return "Promo";
  const base = n.replace(/\s+(2D|3D|4D|XD|IMAX|DBOX|PREMIER|PALCO|SALA)\b.*$/i, "").trim() || n;
  return base.toLowerCase().replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
}

async function abrir(url) {
  try {
    const r = await app.openLink({ url });
    if (r?.isError) window.open(url, "_blank", "noopener");
  } catch {
    window.open(url, "_blank", "noopener");
  }
}

// Ícono de butaca de cine (respaldo, asiento y apoyabrazos), coloreado según disponibilidad.
function butaca(color, etiqueta) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "butaca");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", etiqueta);
  svg.style.color = color;
  const path = document.createElementNS(NS, "path");
  path.setAttribute("fill", "currentColor");
  path.setAttribute(
    "d",
    "M7.5 1.5h9a2 2 0 0 1 2 2V13h-13V3.5a2 2 0 0 1 2-2Z" + // respaldo alto
      "M2.5 10h1.2A1.3 1.3 0 0 1 5 11.3V18H1.2v-6.7A1.3 1.3 0 0 1 2.5 10Z" + // apoyabrazos izq.
      "M20.3 10h1.2a1.3 1.3 0 0 1 1.3 1.3V18H19v-6.7a1.3 1.3 0 0 1 1.3-1.3Z" + // apoyabrazos der.
      "M6 14h12a.8.8 0 0 1 .8.8V18H5.2v-3.2A.8.8 0 0 1 6 14Z" + // asiento
      "M2.2 19h2.6v3.5H2.2zM19.2 19h2.6v3.5h-2.6z" // patas
  );
  svg.append(path);
  return svg;
}

const NIVELES = {
  libre: { color: "var(--libre)", texto: "Hay buena disponibilidad" },
  medio: { color: "var(--medio)", texto: "Se está llenando" },
  lleno: { color: "var(--lleno)", texto: "Quedan pocas butacas" },
};

function nivelOcupacion(libres, cap) {
  if (!cap) return null;
  const r = libres / cap;
  return r > 0.5 ? "libre" : r > 0.2 ? "medio" : "lleno";
}

function hora(h, restriccionPelicula) {
  const cap = h.capacidad ?? 0;
  const libres = Math.max(0, Math.min(h.butacas_disponibles ?? 0, cap || Infinity));
  const nivel = nivelOcupacion(libres, cap);
  // Marca solo las funciones cuya restricción difiere de la película completa.
  const marcaR = h.con_restriccion && !restriccionPelicula;
  const titulo = [cap ? `${libres} de ${cap} butacas libres` : null, marcaR ? "Función con restricción de distribuidora" : null]
    .filter(Boolean).join(". ");
  return el(
    "span",
    { class: "hora num", title: titulo || null },
    nivel ? butaca(NIVELES[nivel].color, `${NIVELES[nivel].texto}: ${libres} de ${cap} libres`) : null,
    el("b", {}, h.hora),
    el("small", {}, abreviaIdioma(h.idioma)),
    marcaR ? el("span", { class: "r", "aria-label": "con restricción" }, "R") : null
  );
}

function bloqueRestriccion(p) {
  if (p.restriccion == null) return null;
  return el("p", { class: `restriccion ${p.restriccion ? "si" : "no"}` },
    p.restriccion ? "Con restricción" : "Sin restricción");
}

function render() {
  if (!datos) return;
  const { pelicula: p, filas } = datos;
  const lugar = datos.ciudad ?? (datos.cines?.length && datos.cines.length <= 3
    ? datos.cines.map((c) => c.replace(/^Cinemark\s+/i, "")).join(" y ")
    : null);
  const meta = [rangoLegible(datos.dias), lugar, duracion(p.duracion_min), p.clasificacion].filter(Boolean);
  const dias = datos.dias?.length ? datos.dias : [...new Set(filas.map((f) => f.fecha).filter(Boolean))];
  if (!diaSel || !dias.includes(diaSel)) diaSel = dias[0] ?? null;

  const afiche = el("div", { class: "columna-afiche" },
    p.poster ? el("img", { class: "poster", src: p.poster, alt: `Afiche de ${p.titulo}` }) : el("div", { class: "poster" }),
    el("button", { class: "comprar", onclick: () => abrir(p.url), title: "Abrir la película en cinemark.cl" }, "Comprar"));

  const info = el("div", { class: "info" },
    el("h1", { class: "titulo" }, p.titulo),
    el("p", { class: "meta" }, meta.map((m) => el("span", {}, m))),
    bloqueRestriccion(p));

  const lista = el("div", { class: "lista" });

  if (filas.length === 0) {
    const preventa = p.estado === "PRESALE" && p.estreno;
    lista.append(el("p", { class: "vacio" },
      preventa
        ? `Está en preventa: se estrena el ${p.estreno.split("-").reverse().join("/")}. Pide los precios para esa fecha.`
        : "No quedan funciones para esta fecha en los cines consultados. Prueba con otro día u otra ciudad."));
  } else {
    const precioDe = (f) => f.precio_general ?? f.precio_promo ?? null;

    if (dias.length > 1) {
      const minDia = Object.fromEntries(dias.map((d) => [d,
        Math.min(...filas.filter((f) => f.fecha === d).map(precioDe).filter((x) => x != null))]));
      const minSemana = Math.min(...Object.values(minDia));
      const variosPrecios = new Set(Object.values(minDia)).size > 1;
      lista.append(el("div", { class: "dias", role: "tablist", "aria-label": "Día" },
        dias.map((d) => el("button", {
          role: "tab", class: "dia", "aria-selected": String(d === diaSel),
          onclick: () => { diaSel = d; render(); },
        },
          el("span", { class: "dia-nombre" }, diaCorto(d)),
          el("span", { class: `dia-precio num${variosPrecios && minDia[d] === minSemana ? " barato" : ""}` },
            Number.isFinite(minDia[d]) ? `desde ${dinero(minDia[d])}` : "—")))));
    }

    const delDia = diaSel ? filas.filter((f) => !f.fecha || f.fecha === diaSel) : filas;
    const ordenadas = [...delDia].sort((a, b) =>
      (precioDe(a) ?? Infinity) - (precioDe(b) ?? Infinity) || a.horarios[0].hora.localeCompare(b.horarios[0].hora));
    const minimo = Math.min(...ordenadas.map(precioDe).filter((x) => x != null));
    const hayVarios = new Set(ordenadas.map(precioDe)).size > 1;

    lista.append(el("ol", { class: "cines" },
      ordenadas.map((f) => {
        const esTop = hayVarios && precioDe(f) === minimo;
        return el("li", { class: `cine${esTop ? " top" : ""}` },
          el("h2", { class: "cine-nombre" },
            f.cine.replace(/^Cinemark\s+/i, ""),
            el("span", { class: "formato" }, f.formato),
            esTop && el("span", { class: "marca-top" }, "Más barato")),
          el("span", { class: "precio num" }, f.error ? "Sin precio" : dinero(precioDe(f))),
          f.precio_promo != null && f.precio_general != null &&
            el("span", { class: "promo num" }, nombrePromo(f.promo_nombre), " ", el("strong", {}, dinero(f.precio_promo))),
          el("div", { class: "horarios" }, f.horarios.map((h) => hora(h, p.restriccion))));
      })));

    const cargo = filas.find((f) => f.cargo_servicio != null)?.cargo_servicio;
    lista.append(el("p", { class: "pie" },
      [cargo != null ? `Precio de la entrada general con cargo por servicio incluido (${dinero(cargo)}).` : null,
       datos.nota ?? null,
       `${datos.cines_consultados} cines consultados.`].filter(Boolean).join(" ")));
  }

  root.replaceChildren(el("article", { class: "tarjeta" }, afiche, info, lista));
}

function aplicarContexto(ctx) {
  if (!ctx) return;
  if (ctx.theme) {
    applyDocumentTheme(ctx.theme);
    document.documentElement.dataset.theme = ctx.theme;
  }
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
}

const app = new App({ name: "cinemark-precios", version: "1.0.0" }, {}, { autoResize: true });

app.ontoolinput = (params) => {
  const a = params?.arguments ?? {};
  if (!datos) {
    root.replaceChildren(el("p", { class: "cargando" },
      `Buscando ${a.pelicula ?? "funciones"}${a.ciudad ? ` en ${a.ciudad}` : ""}`));
  }
};

app.ontoolresult = (params) => {
  if (params?.isError) {
    const msg = params.content?.find((c) => c.type === "text")?.text ?? "No se pudo consultar Cinemark.";
    root.replaceChildren(el("p", { class: "vacio" }, msg));
    return;
  }
  let d = params?.structuredContent;
  if (!d?.filas) {
    try { d = JSON.parse(params.content?.find((c) => c.type === "text")?.text ?? ""); } catch { d = null; }
  }
  if (!d?.filas) {
    root.replaceChildren(el("p", { class: "vacio" }, "La respuesta no trae funciones para mostrar."));
    return;
  }
  datos = d;
  render();
};

app.ontoolcancelled = () => {
  if (!datos) root.replaceChildren(el("p", { class: "vacio" }, "Consulta cancelada."));
};

app.onhostcontextchanged = aplicarContexto;

await app.connect();
aplicarContexto(app.getHostContext());
