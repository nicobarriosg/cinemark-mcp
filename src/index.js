// Worker de prueba: ¿Cinemark deja pasar requests desde Cloudflare Workers?
// Abre la URL del Worker y mira el status de cada llamada.
const BFF = "https://bff.cinemark.cl/api";
const HEADERS = { accept: "application/json", country: "CL" };

async function probe(path) {
  try {
    const r = await fetch(BFF + path, { headers: HEADERS });
    const text = await r.text();
    return {
      path,
      status: r.status,
      ok: r.ok && text.trim().startsWith("{"),
      sample: text.slice(0, 200),
    };
  } catch (e) {
    return { path, error: String(e) };
  }
}

export default {
  async fetch() {
    const results = await Promise.all([
      probe("/cinema/theaters?limit=3"),
      probe("/cinema/movies?theater=512"),
      probe("/cinema/showtimes?movieCorporateId=112814&theater=512"),
    ]);
    return Response.json(results, { headers: { "cache-control": "no-store" } });
  },
};
