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

function fechaHoraChile(iso) {
  if (!iso) return { fecha: null, hora: null };
  // Si viene con zona (Z u offset) se convierte a hora de Chile; si no, se asume ya local.
  if (/[zZ]$|[+-]\d\d:?\d\d$/.test(iso)) {
    const s = new Intl.DateTimeFormat("sv-SE", {
      timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).format(new Date(iso));
    const [fecha, hora] = s.split(" ");
    return { fecha, hora };
  }
  return { fecha: iso.slice(0, 10), hora: iso.slice(11, 16) };
}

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
      const { fecha: f, hora } = fechaHoraChile(s.sessionDateTime);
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
      };
    })
    .filter((s) => !dia || s.fecha === dia)
    .sort((a, b) => `${a.fecha} ${a.hora}`.localeCompare(`${b.fecha} ${b.hora}`));
}

// token: canal de venta web de cinemark.cl ("WWW").
export async function precios({ cine_id, sesion_id }, token = "WWW") {
  const qs = new URLSearchParams({
    cinemaId: String(cine_id),
    sessionId: String(sesion_id),
    salesChannelToken: token,
    memberId: "invited",
  });
  const categorias = await bff(`/get-prices?${qs}`);
  return categorias
    .filter((c) => (c.tickets ?? []).length > 0)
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
