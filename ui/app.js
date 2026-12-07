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

function bloqueRestriccion(p) {
  if (p.restriccion == null) return null;
  return el("span", { class: `insignia ${p.restriccion ? "aviso" : "exito"}` },
    p.restriccion ? "Con restricción" : "Sin restricción");
}

function render() {
  if (!datos) return;
  const { pelicula: p, filas } = datos;
  const lugar = datos.ciudad ?? (datos.cines?.length && datos.cines.length <= 3
    ? datos.cines.map((c) => c.replace(/^Cinemark\s+/i, "")).join(" y ")
    : null);
  const formatos = [...new Set(filas.map((f) => f.formato))];
  const formatoUnico = formatos.length === 1 ? formatos[0] : null;
  const meta = [rangoLegible(datos.dias), lugar, formatoUnico, duracion(p.duracion_min), p.clasificacion].filter(Boolean);
  const dias = datos.dias?.length ? datos.dias : [...new Set(filas.map((f) => f.fecha).filter(Boolean))];

  const afiche = el("div", { class: "columna-afiche" },
    p.poster ? el("img", { class: "poster", src: p.poster, alt: `Afiche de ${p.titulo}` }) : el("div", { class: "poster" }));
  const acciones = el("div", { class: "acciones" },
    el("button", { class: "boton", onclick: () => abrir(p.url) }, "Comprar en Cinemark"));

  // Resumen del más barato, arriba (en vez de una etiqueta dentro de la tabla).
  const conPrecio = filas.filter((f) => (f.precio_general ?? f.precio_promo) != null);
  const masBarata = conPrecio.reduce((m, f) => ((f.precio_general ?? f.precio_promo) < (m.precio_general ?? m.precio_promo) ? f : m), conPrecio[0]);
  const variosPrecios = new Set(conPrecio.map((f) => f.precio_general ?? f.precio_promo)).size > 1;
  let resumen = null;
  if (masBarata && variosPrecios) {
    const cuando = dias.length > 1 && masBarata.fecha ? diaCorto(masBarata.fecha) : null;
    const cuandoTxt = cuando ? (["Hoy", "Mañana"].includes(cuando) ? ` ${cuando.toLowerCase()}` : ` el ${cuando}`) : "";
    resumen = el("span", { class: "insignia exito" },
      `Más barato${cuandoTxt} en ${masBarata.cine.replace(/^Cinemark\s+/i, "")}: ${dinero(masBarata.precio_general ?? masBarata.precio_promo)}`);
  }

  const info = el("div", { class: "info" },
    el("h1", { class: "titulo" }, p.titulo),
    el("p", { class: "meta" }, meta.map((m) => el("span", {}, m))),
    el("div", { class: "insignias" }, bloqueRestriccion(p), resumen));

  const lista = el("div", { class: "lista" });

  if (filas.length === 0) {
    const preventa = p.estado === "PRESALE" && p.estreno;
    lista.append(el("p", { class: "vacio" },
      preventa
        ? `Está en preventa: se estrena el ${p.estreno.split("-").reverse().join("/")}. Pide los precios para esa fecha.`
        : "No quedan funciones en los cines consultados. Prueba con otro día u otra ciudad."));
  } else {
    const precioDe = (f) => f.precio_general ?? f.precio_promo ?? null;

    // Filas = cine + formato; columnas = días. Cada celda: precio con los horarios debajo.
    const grupos = new Map();
    for (const f of filas) {
      const k = `${f.cine_id}|${f.formato}`;
      if (!grupos.has(k)) grupos.set(k, { cine: f.cine, formato: f.formato, porDia: {} });
      grupos.get(k).porDia[f.fecha ?? "_"] = f;
    }
    const minFila = (g) => Math.min(...Object.values(g.porDia).map(precioDe).filter((x) => x != null));
    const ordenadas = [...grupos.values()].sort((a, b) => minFila(a) - minFila(b) || a.cine.localeCompare(b.cine));
    const diasLista = dias.length ? dias : ["_"];
    const minimo = Math.min(...filas.map(precioDe).filter((x) => x != null));
    const hayVarios = new Set(filas.map(precioDe)).size > 1;

    // Con pocos días, los días van como columnas. Si hay más de 4 días (desde el jueves Cinemark
    // publica hasta 7), se da vuelta: cines como columnas y días como filas, para que siempre quepa.
    const transpuesta = diasLista.length > 4 && ordenadas.length < diasLista.length;
    const etiquetaGrupo = (g) => [el("span", { class: "cine-nombre" }, g.cine.replace(/^Cinemark\s+/i, "")), formatoUnico ? null : el("span", { class: "formato" }, g.formato)];
    const textoGrupo = (g) => `${g.cine.replace(/^Cinemark\s+/i, "")}${formatoUnico ? "" : " " + g.formato}`;
    const textoDia = (d) => (d === "_" ? "" : diaCorto(d));
    const columnas = transpuesta ? ordenadas : diasLista;
    const renglones = transpuesta ? diasLista : ordenadas;

    const celda = (g, d) => {
      const f = g.porDia[d];
      const etiqueta = transpuesta ? textoGrupo(g) : textoDia(d);
      if (!f) return el("div", { class: "celda vacia", role: "cell", "data-etiqueta": etiqueta }, el("span", { class: "sin" }, "—"));
      const precio = precioDe(f);
      const esTop = hayVarios && precio === minimo;
      return el("div", { class: `celda${esTop ? " top" : ""}`, role: "cell", "data-etiqueta": etiqueta },
        el("span", { class: `precio num${esTop ? " barato" : ""}`, title: esTop ? "El más barato" : null }, f.error ? "Sin precio" : dinero(precio)),
        f.precio_promo != null && f.precio_general != null &&
          el("span", { class: "promo num" }, nombrePromo(f.promo_nombre), " ", el("strong", {}, dinero(f.precio_promo))),
        el("div", { class: "horarios" }, f.horarios.map((h) => hora(h, p.restriccion))));
    };

    if (diasLista.length === 1) {
      const d = diasLista[0];
      lista.append(el("div", { class: "un-dia" },
        ordenadas.map((g) => {
          const c = celda(g, d);
          c.classList.add("cine-col");
          c.removeAttribute("data-etiqueta");
          c.prepend(el("div", { class: "etiqueta-col" }, etiquetaGrupo(g)));
          return c;
        })));
      if (datos.nota) lista.append(el("p", { class: "pie" }, datos.nota));
      root.replaceChildren(el("article", { class: "tarjeta" }, afiche, info, lista, acciones));
      return;
    }

    const tabla = el("div", { class: `semana${transpuesta ? " transpuesta" : ""}`, role: "table", style: `--cols:${columnas.length}` },
      el("div", { class: "fila cabecera-dias", role: "row" },
        el("span", { class: "celda esquina", role: "columnheader" }),
        columnas.map((c) => el("span", { class: "celda dia", role: "columnheader" }, transpuesta ? etiquetaGrupo(c) : textoDia(c)))),
      renglones.map((r) => el("div", { class: "fila", role: "row" },
        el("div", { class: "celda etiqueta", role: "rowheader" },
          transpuesta ? el("span", { class: "dia-fila" }, textoDia(r)) : etiquetaGrupo(r)),
        columnas.map((c) => (transpuesta ? celda(c, r) : celda(r, c))))));
    lista.append(tabla);
    if (datos.nota) lista.append(el("p", { class: "pie" }, datos.nota));
  }

  root.replaceChildren(el("article", { class: "tarjeta" }, afiche, info, lista, acciones));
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
    el("div", { class: "columna-afiche" }, el("div", { class: "poster hueso" })),
    el("div", { class: "info" }, linea("70%", 18), linea("55%"), linea("28%", 20)),
    el("div", { class: "lista" },
      [0, 1].map(() => el("div", { class: "hueso-fila" }, linea("30%"), linea("22%", 18), linea("60%")))));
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
