// Vista de comparar_precios: se dibuja dentro de Claude como MCP App.
import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps";

const root = document.getElementById("app");
const clp = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });
const dinero = (n) => (n == null ? "—" : clp.format(n));
let datos = null;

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

function abreviaIdioma(i) {
  if (!i) return "";
  const n = i.toLowerCase();
  return n.startsWith("sub") ? "Sub" : n.startsWith("dob") ? "Dob" : i;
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

// Colores semánticos de Claude (se adaptan solos a modo claro/oscuro).
const NIVELES = {
  libre: { color: "var(--color-text-success)", texto: "Hay buena disponibilidad" },
  medio: { color: "var(--color-text-warning)", texto: "Se está llenando" },
  lleno: { color: "var(--color-text-danger)", texto: "Quedan pocas butacas" },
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

function textoRestriccion(p) {
  if (p.restriccion == null) return null;
  return el("p", { class: `restriccion ${p.restriccion ? "si" : "no"}` },
    p.restriccion ? "Con restricción" : "Sin restricción");
}

// Afiche grande a la izquierda con la restricción debajo; a la derecha, cada cine con su precio y funciones por día.
function render() {
  if (!datos) return;
  const { pelicula: p, filas } = datos;
  const precioDe = (f) => f.precio_general ?? f.precio_promo ?? null;
  const dias = datos.dias?.length ? datos.dias : [...new Set(filas.map((f) => f.fecha).filter(Boolean))];
  const unDia = dias.length <= 1;
  const formatos = new Set(filas.map((f) => f.formato));

  // Botón de compra solo cuando se consulta un único cine.
  const unCine = (datos.cines?.length ?? 0) === 1;
  const izquierda = el("div", { class: "izquierda" },
    p.poster ? el("img", { class: "poster", src: p.poster, alt: p.titulo }) : el("div", { class: "poster", role: "img", "aria-label": p.titulo }),
    textoRestriccion(p),
    unCine && p.url ? el("button", { class: "boton", onclick: () => abrir(p.url), title: "Abrir en cinemark.cl" }, "Comprar") : null);

  const derecha = el("div", { class: "derecha" });

  if (filas.length === 0) {
    const preventa = p.estado === "PRESALE" && p.estreno;
    derecha.append(el("p", { class: "vacio" },
      preventa
        ? `En preventa: se estrena el ${p.estreno.split("-").reverse().join("/")}.`
        : "No quedan funciones en tus cines."));
  } else {
    const conPrecio = filas.map(precioDe).filter((x) => x != null);
    const minimo = Math.min(...conPrecio);
    const variosPrecios = new Set(conPrecio).size > 1;

    // Un bloque por cine (y formato, si hay más de uno).
    const grupos = new Map();
    for (const f of filas) {
      const k = `${f.cine_id}|${f.formato}`;
      if (!grupos.has(k)) grupos.set(k, { cine: f.cine, formato: f.formato, filas: [] });
      grupos.get(k).filas.push(f);
    }
    const orden = (datos.cines ?? []);
    const bloques = [...grupos.values()].sort((a, b) =>
      (orden.indexOf(a.cine) - orden.indexOf(b.cine)) || a.formato.localeCompare(b.formato));

    for (const g of bloques) {
      const filasCine = g.filas.sort((a, b) => (a.fecha ?? "").localeCompare(b.fecha ?? ""));
      derecha.append(el("section", { class: "cine" },
        el("h2", { class: "cine-nombre" },
          g.cine.replace(/^Cinemark\s+/i, ""),
          formatos.size > 1 ? el("span", { class: "formato" }, g.formato) : null),
        filasCine.map((f) => {
          const precio = precioDe(f);
          const barato = variosPrecios && precio === minimo;
          return el("div", { class: "dia" },
            el("div", { class: "dia-linea" },
              unDia ? null : el("span", { class: "dia-nombre" }, diaCorto(f.fecha)),
              el("span", { class: `precio num${barato ? " barato" : ""}` }, f.error ? "Sin precio" : dinero(precio))),
            el("div", { class: "horarios" }, f.horarios.map((h) => hora(h, p.restriccion))));
        })));
    }
    if (datos.nota) derecha.append(el("p", { class: "pie" }, datos.nota));
  }

  root.replaceChildren(el("article", { class: "tarjeta" }, izquierda, derecha));
}

function aplicarContexto(ctx) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
}

const app = new App({ name: "cinemark-precios", version: "1.0.0" }, {}, { autoResize: true });

// Esqueleto con la misma forma que la tarjeta final (Claude recomienda esqueletos en vez de spinners).
function esqueleto() {
  const linea = (w, h = 12) => el("span", { class: "hueso", style: `width:${w};height:${h}px` });
  return el("article", { class: "tarjeta", "aria-busy": "true", "aria-label": "Buscando funciones" },
    el("div", { class: "izquierda" }, el("div", { class: "poster hueso" }), linea("60%")),
    el("div", { class: "derecha" },
      [0, 1].map(() => el("div", { class: "hueso-bloque" }, linea("45%", 14), linea("30%", 18), linea("80%")))));
}

app.ontoolinput = () => {
  if (!datos) root.replaceChildren(esqueleto());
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

root.replaceChildren(esqueleto());
await app.connect();
aplicarContexto(app.getHostContext());
