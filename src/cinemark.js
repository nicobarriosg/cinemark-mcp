// Cliente de la API pública de Cinemark Chile (la misma que usa cinemark.cl en modo invitado).

const BFF = "https://bff.cinemark.cl/api";
const TZ = "America/Santiago";

async function bff(path) {
  const r = await fetch(BFF + path, {
    headers: { accept: "application/json", country: "CL" },
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`Cinemark respondió ${r.status} en ${path.split("?")[0]}: ${text.slice(0, 200)}`);
  try {
    return JSON.parse(text).data;
  } catch {
    throw new Error(`Cinemark no devolvió JSON en ${path.split("?")[0]} (¿bloqueo anti-bot?)`);
  }
}

const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const pesos = (centavos) => (typeof centavos === "number" ? Math.round(centavos / 100) : null);

// Ojo: sessionDateTime viene con "Z" pero en realidad es la hora LOCAL de Chile
// (ej. "2026-12-08T12:50:00.000Z" es la función de las 12:50 que muestra cinemark.cl).
// Por eso no se convierte de zona: se toma tal cual.
function fechaHoraLocal(iso, fechaDisplay) {
  if (!iso) return { fecha: fechaDisplay ?? null, hora: null };
  const s = String(iso);
  return { fecha: fechaDisplay ?? s.slice(0, 10), hora: s.slice(11, 16) };
}

// Cinemark marca con la etiqueta "RESTRICCIÓN" las películas (y funciones) con restricción de la
// distribuidora: en esas no aplican convenios ni la mayoría de los descuentos.
const tieneRestriccion = (tags) => (tags ?? []).some((t) => norm(t?.label ?? t?.name ?? t).includes("restric"));
const etiquetas = (tags) => (tags ?? []).map((t) => t?.label ?? t?.name ?? String(t)).filter(Boolean);
// Promos bancarias ("promo tarjetas"): se omiten salvo que se pidan.
const esPromoBancaria = (categoria) => /promo|tarjeta|banco/.test(norm(categoria));

export const hoyChile = () => new Intl.DateTimeFormat("sv-SE", { timeZone: TZ }).format(new Date());

export async function listarCines({ buscar } = {}) {
  const cines = await bff("/cinema/theaters?limit=1000");
  const q = norm(buscar);
  return cines
    .filter((c) => !q || norm(`${c.name} ${c.city} ${c.address}`).includes(q))
    .map((c) => ({ id: c.id, nombre: c.name, ciudad: c.city, direccion: c.address }));
}

export async function cartelera({ cine_id, buscar } = {}) {
  const pelis = await bff("/cinema/movies" + (cine_id ? `?theater=${encodeURIComponent(cine_id)}` : ""));
  const q = norm(buscar);
  return pelis
    .filter((p) => !q || norm(p.title).includes(q))
    .map((p) => ({
      pelicula_id: p.corporateId,
      titulo: p.title,
      estado: p.status,
      estreno: p.openingDate?.slice(0, 10) ?? null,
      duracion_min: p.runTime ?? null,
      clasificacion: p.rating ?? null,
      restriccion: tieneRestriccion(p.tags),
      etiquetas: etiquetas(p.tags),
      formatos: (p.formats ?? []).map((f) => f.name),
      idiomas: (p.languages ?? []).map((l) => l.name),
    }));
}

export async function funciones({ pelicula_id, cine_ids, fecha }) {
  const dia = fecha === "hoy" ? hoyChile() : fecha;
  const data = await bff(
    `/cinema/showtimes?movieCorporateId=${encodeURIComponent(pelicula_id)}&theater=${cine_ids.map(encodeURIComponent).join(",")}`
  );
  return data
    .map((s) => {
      const { fecha: f, hora } = fechaHoraLocal(s.sessionDateTime, s.sessionDisplayDate);
      return {
        sesion_id: s.sessionId,
        cine_id: Number(s.theaterId),
        sala: s.theaterRoom,
        fecha: f,
        hora,
        formato: s.sessionFormat ?? (s.formats ?? []).map((x) => x.name ?? x.shortName).join(" + "),
        idioma: s.language?.name ?? null,
        butacas_disponibles: s.occupation?.availableSeats ?? null,
        capacidad: s.occupation?.capacity ?? null,
        con_restriccion: tieneRestriccion(s.tags),
      };
    })
    .filter((s) => !dia || s.fecha === dia)
    .sort((a, b) => `${a.fecha} ${a.hora}`.localeCompare(`${b.fecha} ${b.hora}`));
}

// token: canal de venta web de cinemark.cl ("WWW").
export async function precios({ cine_id, sesion_id, incluir_promos = false }, token = "WWW") {
  const qs = new URLSearchParams({
    cinemaId: String(cine_id),
    sessionId: String(sesion_id),
    salesChannelToken: token,
    memberId: "invited",
  });
  const categorias = await bff(`/get-prices?${qs}`);
  return categorias
    .filter((c) => (c.tickets ?? []).length > 0 && (incluir_promos || !esPromoBancaria(c.title)))
    .map((c) => ({
      categoria: c.title,
      entradas: c.tickets.map((t) => {
        const o = t.buyOptions?.[0] ?? {};
        return {
          nombre: t.title,
          precio_total: pesos(o.totalWithFee ?? o.value),
          precio_sin_cargo: pesos(o.priceInCents),
          cargo_servicio: pesos(t.bookingFeeOverride),
          solo_tarjeta: Boolean(t.isPaymentByCreditCardOnly),
          maximo: o.maxQty ?? null,
        };
      }),
    }));
}

// ---------- comparar_precios ----------

const ahoraChile = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date());

// Workers permite 50 subrequests por invocación (plan gratis): 3 fijas + 1 por cine/formato.
const MAX_GRUPOS = 44;

async function buscarPelicula(pelicula) {
  const pelis = await bff("/cinema/movies");
  const q = norm(pelicula);
  const porId = pelis.find((p) => String(p.corporateId) === String(pelicula).trim());
  if (porId) return porId;
  const palabras = q.split(/[^a-z0-9]+/).filter(Boolean);
  const candidatas = pelis.filter((p) => {
    const t = norm(p.title);
    return t.includes(q) || palabras.every((w) => t.split(/[^a-z0-9]+/).includes(w) || (w.length > 3 && t.includes(w)));
  });
  if (candidatas.length === 0) {
    throw new Error(`No encontré "${pelicula}" en la cartelera de Cinemark. Usa 'cartelera' para ver los títulos.`);
  }
  // Prioriza: título exacto, luego en cartelera (no preventa), luego el título más corto.
  const rank = (p) => [norm(p.title) === q ? 0 : 1, p.status === "SHOWING_NOW" ? 0 : 1, p.title.length];
  return candidatas.sort((a, b) => {
    const ra = rank(a), rb = rank(b);
    return ra[0] - rb[0] || ra[1] - rb[1] || ra[2] - rb[2];
  })[0];
}

const sinCargo = (e) =>
  e == null ? null : e.precio_sin_cargo ?? (e.precio_total != null && e.cargo_servicio != null ? e.precio_total - e.cargo_servicio : e.precio_total);

function minPor(entradas) {
  return entradas.reduce((m, e) => (e.precio_total != null && (!m || e.precio_total < m.precio_total) ? e : m), null);
}

// fecha: "semana" (por defecto: todo lo publicado, normalmente hasta el miércoles), "hoy", "mañana" o YYYY-MM-DD.
function resolverFecha(fecha) {
  const f = norm(fecha ?? "semana").trim();
  if (!f || f === "semana") return null;
  if (f === "hoy") return hoyChile();
  if (f === "manana") {
    const [y, m, d] = hoyChile().split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  }
  return fecha;
}

export async function compararPrecios({ pelicula, ciudad, cine_ids, fecha, formato, incluir_promos = false }, token = "WWW") {
  const dia = resolverFecha(fecha);
  const [peli, todos] = await Promise.all([buscarPelicula(pelicula), listarCines({})]);

  let cines = todos;
  if (cine_ids?.length) cines = todos.filter((c) => cine_ids.includes(c.id));
  else if (ciudad) {
    const q = norm(ciudad);
    cines = todos.filter((c) => norm(`${c.ciudad} ${c.nombre} ${c.direccion}`).includes(q));
  }
  if (cines.length === 0) throw new Error(`No hay cines Cinemark que coincidan con "${ciudad ?? cine_ids}".`);
  cines = cines.slice(0, 25);
  const nombreCine = Object.fromEntries(cines.map((c) => [c.id, c.nombre]));

  let sesiones = await funciones({ pelicula_id: peli.corporateId, cine_ids: cines.map((c) => c.id), fecha: dia ?? undefined });
  // Quita las funciones de hoy que ya empezaron y cualquier fecha pasada.
  const hoy = hoyChile(), ahora = ahoraChile();
  sesiones = sesiones.filter((s) => s.fecha > hoy || (s.fecha === hoy && s.hora >= ahora));
  // Formato: por defecto solo la 2D normal (sin XD, DBOX, Premier, etc.). "todos" muestra todo.
  // Si la película no tiene 2D normal en esos cines, se muestran todos los formatos con un aviso.
  let avisoFormato = null;
  const f = norm(formato ?? "2d").trim();
  if (f !== "todos" && f !== "todo") {
    const filtradas = f === "2d"
      ? sesiones.filter((s) => norm(s.formato).trim() === "2d")
      : sesiones.filter((s) => norm(s.formato).includes(f));
    if (filtradas.length === 0 && sesiones.length > 0) {
      const disponibles = [...new Set(sesiones.map((s) => s.formato))].join(", ");
      avisoFormato = `No hay funciones en ${formato ?? "2D"}; se muestran los formatos disponibles (${disponibles}).`;
    } else {
      sesiones = filtradas;
    }
  }

  // Un precio por día + cine + formato (el precio cambia según el día, no entre horarios del mismo día).
  const grupos = new Map();
  for (const s of sesiones) {
    const k = `${s.fecha}|${s.cine_id}|${s.formato}`;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(s);
  }
  const lista = [...grupos.values()].slice(0, MAX_GRUPOS);

  const filas = await Promise.all(
    lista.map(async (ses) => {
      const s0 = ses[0];
      let general = null, promo = null, error = null;
      try {
        const cats = await precios({ cine_id: s0.cine_id, sesion_id: s0.sesion_id, incluir_promos }, token);
        const gen = cats.filter((c) => norm(c.categoria) === "general").flatMap((c) => c.entradas);
        const otras = cats.filter((c) => norm(c.categoria) !== "general").flatMap((c) => c.entradas);
        general = minPor(gen);
        promo = minPor(otras);
      } catch (e) {
        error = String(e?.message ?? e);
      }
      return {
        fecha: s0.fecha,
        cine_id: s0.cine_id,
        cine: nombreCine[s0.cine_id] ?? String(s0.cine_id),
        formato: s0.formato,
        // Precio de la entrada sin el cargo por servicio (el cargo se informa aparte en cargo_servicio).
        precio_general: sinCargo(general),
        ...(incluir_promos
          ? { precio_promo: sinCargo(promo), promo_nombre: promo?.nombre ?? null, promo_solo_tarjeta: promo?.solo_tarjeta ?? null }
          : {}),
        cargo_servicio: (general ?? promo)?.cargo_servicio ?? null,
        horarios: ses.map((s) => ({
          sesion_id: s.sesion_id,
          hora: s.hora,
          idioma: s.idioma,
          butacas_disponibles: s.butacas_disponibles,
          capacidad: s.capacidad,
          con_restriccion: s.con_restriccion,
        })),
        ...(error ? { error } : {}),
      };
    })
  );

  const precioOrden = (f) => f.precio_general ?? f.precio_promo ?? Infinity;
  filas.sort((a, b) => a.fecha.localeCompare(b.fecha) || precioOrden(a) - precioOrden(b) || a.horarios[0].hora.localeCompare(b.horarios[0].hora));
  const dias = [...new Set(filas.map((f) => f.fecha))];

  return {
    pelicula: {
      id: peli.corporateId,
      titulo: peli.title,
      estado: peli.status,
      estreno: peli.openingDate?.slice(0, 10) ?? null,
      duracion_min: peli.runTime ?? null,
      clasificacion: peli.rating ?? null,
      restriccion: tieneRestriccion(peli.tags),
      etiquetas: etiquetas(peli.tags),
      poster: peli.posterUrl ?? null,
      url: peli.slug ? `https://www.cinemark.cl/pelicula/${peli.slug}` : "https://www.cinemark.cl",
    },
    fecha: dia ?? "semana",
    dias,
    hoy,
    ciudad: ciudad ?? null,
    cines: cines.map((c) => c.nombre),
    cines_consultados: cines.length,
    filas,
    ...(avisoFormato || grupos.size > MAX_GRUPOS
      ? { nota: [avisoFormato, grupos.size > MAX_GRUPOS ? `Se muestran ${MAX_GRUPOS} de ${grupos.size} combinaciones cine/formato.` : null].filter(Boolean).join(" ") }
      : {}),
  };
}
