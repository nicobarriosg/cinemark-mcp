// Vista de comparar_precios: se dibuja dentro de Claude como MCP App.
import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps";

const root = document.getElementById("app");
const clp = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });
const dinero = (n) => (n == null ? "—" : clp.format(n));
let datos = null;
let orden = "general";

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

function fechaLegible(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const f = new Date(y, m - 1, d);
  const hoy = new Date();
  const esHoy = f.toDateString() === hoy.toDateString();
  const txt = f.toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long" });
  return esHoy ? `Hoy, ${txt}` : txt[0].toUpperCase() + txt.slice(1);
}

function duracion(min) {
  if (!min) return null;
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`;
}

function colorOcupacion(libres, cap) {
  if (!cap) return "var(--color-border-primary)";
  const r = libres / cap;
  return r > 0.5 ? "var(--libre)" : r > 0.2 ? "var(--medio)" : "var(--lleno)";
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

function hora(h) {
  const cap = h.capacidad ?? 0;
  const libres = Math.max(0, Math.min(h.butacas_disponibles ?? 0, cap || Infinity));
  const ocupadas = cap ? 1 - libres / cap : 0;
  return el(
    "span",
    { class: "hora num", title: cap ? `${libres} de ${cap} butacas libres` : null },
    el("b", {}, h.hora),
    el("small", {}, abreviaIdioma(h.idioma)),
    el("span", { class: "ocupacion", "aria-hidden": "true" },
      el("i", { style: `width:${Math.round(ocupadas * 100)}%;background:${colorOcupacion(libres, cap)}` }))
  );
}

function filaOrdenada() {
  const f = [...datos.filas];
  const key = orden === "promo" ? (x) => x.precio_promo ?? x.precio_general ?? Infinity : (x) => x.precio_general ?? x.precio_promo ?? Infinity;
  return f.sort((a, b) => key(a) - key(b) || a.horarios[0].hora.localeCompare(b.horarios[0].hora));
}

function render() {
  if (!datos) return;
  const { pelicula: p, filas } = datos;
  root.replaceChildren();

  const meta = [fechaLegible(datos.fecha), datos.ciudad, duracion(p.duracion_min), p.clasificacion].filter(Boolean);
  root.append(
    el("header", { class: "cabecera" },
      p.poster ? el("img", { class: "poster", src: p.poster, alt: `Afiche de ${p.titulo}` }) : el("div", { class: "poster" }),
      el("div", {},
        el("h1", { class: "titulo" }, p.titulo),
        el("p", { class: "meta" }, meta.map((m) => el("span", {}, m))),
        el("div", { class: "acciones" },
          el("button", { class: "comprar", onclick: () => abrir(p.url) }, "Comprar en Cinemark"),
          filas.some((f) => f.precio_promo != null) &&
            el("div", { class: "orden", role: "group", "aria-label": "Ordenar por" },
              el("button", { "aria-pressed": String(orden === "general"), onclick: () => { orden = "general"; render(); } }, "Precio normal"),
              el("button", { "aria-pressed": String(orden === "promo"), onclick: () => { orden = "promo"; render(); } }, "Con promo"))
        )
      )
    )
  );

  if (filas.length === 0) {
    const preventa = p.estado === "PRESALE" && p.estreno;
    root.append(el("p", { class: "vacio" },
      preventa
        ? `Está en preventa: se estrena el ${p.estreno.split("-").reverse().join("/")}. Pide los precios para esa fecha.`
        : "No quedan funciones para esta fecha en los cines consultados. Prueba con otro día u otra ciudad."));
    return;
  }

  const ordenadas = filaOrdenada();
  const precioDe = (f) => (orden === "promo" ? f.precio_promo ?? f.precio_general : f.precio_general ?? f.precio_promo);
  const minimo = Math.min(...ordenadas.map(precioDe).filter((x) => x != null));

  root.append(
    el("ol", { class: "entradas" },
      ordenadas.map((f) => {
        const esTop = precioDe(f) === minimo;
        const principal = orden === "promo" && f.precio_promo != null ? f.precio_promo : f.precio_general ?? f.precio_promo;
        const etiqueta = orden === "promo" && f.precio_promo != null ? nombrePromo(f.promo_nombre) : "Entrada general";
        return el("li", { class: `entrada${esTop ? " top" : ""}` },
          el("div", { class: "cuerpo" },
            el("h2", { class: "cine" },
              f.cine.replace(/^Cinemark\s+/i, ""),
              el("span", { class: "formato" }, f.formato),
              esTop && el("span", { class: "marca-top" }, "Más barato")),
            el("div", { class: "horarios" }, f.horarios.map(hora)),
            f.error && el("p", { class: "pie" }, "No se pudo obtener el precio de esta función.")
          ),
          el("div", { class: "talon" },
            el("span", { class: "precio-label" }, etiqueta),
            el("span", { class: "precio num" }, dinero(principal)),
            orden === "general" && f.precio_promo != null &&
              el("span", { class: "promo num" },
                nombrePromo(f.promo_nombre),
                " ", el("strong", {}, dinero(f.precio_promo))),
            orden === "promo" && f.precio_general != null && f.precio_promo != null &&
              el("span", { class: "promo num" }, "Normal ", el("strong", {}, dinero(f.precio_general)))
          )
        );
      })
    )
  );

  const cargo = filas.find((f) => f.cargo_servicio != null)?.cargo_servicio;
  root.append(el("p", { class: "pie" },
    [cargo != null ? `Precios con cargo por servicio incluido (${dinero(cargo)}).` : null,
     datos.nota ?? null,
     `${datos.cines_consultados} cines consultados.`].filter(Boolean).join(" ")));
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
