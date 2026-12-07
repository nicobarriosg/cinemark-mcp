// MCP de Cinemark Chile sobre Cloudflare Workers.
// Servidor MCP sin estado (Streamable HTTP, respuestas JSON) en /mcp.
// No usa dependencias: implementa directamente el JSON-RPC de MCP.

const BFF = "https://bff.cinemark.cl/api";
const TZ = "America/Santiago";
const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_INFO = { name: "cinemark-chile", version: "1.0.0" };

// ---------- Cliente de la API de Cinemark ----------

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

function hoyChile() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: TZ }).format(new Date());
}

// ---------- Herramientas ----------

const TOOLS = [
  {
    name: "listar_cines",
    description: "Lista los cines Cinemark de Chile con su id, ciudad y dirección. El id se usa en las demás herramientas.",
    inputSchema: {
      type: "object",
      properties: {
        buscar: { type: "string", description: "Filtra por nombre, ciudad o dirección (ej: 'Alto Las Condes', 'Viña')." },
      },
    },
    async run({ buscar } = {}) {
      const cines = await bff("/cinema/theaters?limit=1000");
      const q = norm(buscar);
      return cines
        .filter((c) => !q || norm(`${c.name} ${c.city} ${c.address}`).includes(q))
        .map((c) => ({ id: c.id, nombre: c.name, ciudad: c.city, direccion: c.address }));
    },
  },
  {
    name: "cartelera",
    description: "Películas en cartelera (todo Chile o de un cine). Devuelve el pelicula_id que pide 'funciones'.",
    inputSchema: {
      type: "object",
      properties: {
        cine_id: { type: "number", description: "Id del cine (de listar_cines). Opcional." },
        buscar: { type: "string", description: "Filtra por título. Opcional." },
      },
    },
    async run({ cine_id, buscar } = {}) {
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
    },
  },
  {
    name: "funciones",
    description: "Horarios de una película en uno o varios cines, con disponibilidad de butacas. Devuelve el sesion_id que pide 'precios'.",
    inputSchema: {
      type: "object",
      properties: {
        pelicula_id: { type: "string", description: "pelicula_id de 'cartelera'." },
        cine_ids: { type: "array", items: { type: "number" }, description: "Ids de cines (de listar_cines)." },
        fecha: { type: "string", description: "YYYY-MM-DD (hora de Chile). Opcional; sin ella trae todas las fechas." },
      },
      required: ["pelicula_id", "cine_ids"],
    },
    async run({ pelicula_id, cine_ids, fecha }) {
      if (!pelicula_id || !Array.isArray(cine_ids) || cine_ids.length === 0) {
        throw new Error("Faltan pelicula_id o cine_ids.");
      }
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
    },
  },
  {
    name: "precios",
    description: "Precios de las entradas de una función (general, promociones bancarias, etc.), en pesos chilenos.",
    inputSchema: {
      type: "object",
      properties: {
        cine_id: { type: "number", description: "Id del cine." },
        sesion_id: { type: "string", description: "sesion_id de 'funciones'." },
      },
      required: ["cine_id", "sesion_id"],
    },
    async run({ cine_id, sesion_id }, env) {
      const token = env?.SALES_CHANNEL_TOKEN;
      if (!token) {
        throw new Error(
          "Falta la variable SALES_CHANNEL_TOKEN en el Worker. Es el código de 3 letras que usa cinemark.cl en la llamada a /api/get-prices."
        );
      }
      const qs = new URLSearchParams({
        cinemaId: String(cine_id),
        sessionId: String(sesion_id),
        salesChannelToken: token,
        memberId: "invitado",
      });
      const categorias = await bff(`/get-prices?${qs}`);
      return categorias.map((c) => ({
        categoria: c.title,
        entradas: (c.tickets ?? []).map((t) => {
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
    },
  },
];

// ---------- Protocolo MCP (JSON-RPC 2.0) ----------

const rpcResult = (id, result) => ({ jsonrpc: "2.0", id, result });
const rpcError = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function handleMessage(msg, env) {
  const { id, method, params } = msg ?? {};
  const isNotification = id === undefined || id === null;

  if (msg?.jsonrpc !== "2.0" || typeof method !== "string") {
    return isNotification ? null : rpcError(id, -32600, "Invalid Request");
  }

  switch (method) {
    case "initialize": {
      const requested = params?.protocolVersion;
      return rpcResult(id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions:
          "Flujo típico: listar_cines → cartelera → funciones → precios. Los precios están en pesos chilenos y la hora es de Chile.",
      });
    }
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, {
        tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
      });
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === params?.name);
      if (!tool) return rpcError(id, -32602, `Herramienta desconocida: ${params?.name}`);
      try {
        const data = await tool.run(params?.arguments ?? {}, env);
        return rpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
          structuredContent: { resultado: data },
        });
      } catch (e) {
        return rpcResult(id, { content: [{ type: "text", text: String(e?.message ?? e) }], isError: true });
      }
    }
    default:
      if (isNotification) return null; // notifications/initialized, etc.
      return rpcError(id, -32601, `Método no soportado: ${method}`);
  }
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, GET, DELETE, OPTIONS",
  "access-control-allow-headers": "content-type, accept, mcp-session-id, mcp-protocol-version, authorization",
  "access-control-expose-headers": "mcp-session-id",
};

async function handleMcp(request, env) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  // Servidor sin estado: no ofrecemos stream SSE por GET ni sesiones que cerrar.
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: { ...CORS, allow: "POST" } });

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json(rpcError(null, -32700, "Parse error"), { status: 400, headers: CORS });
  }

  const batch = Array.isArray(body);
  const responses = (await Promise.all((batch ? body : [body]).map((m) => handleMessage(m, env)))).filter(Boolean);

  if (responses.length === 0) return new Response(null, { status: 202, headers: CORS });
  return Response.json(batch ? responses : responses[0], { headers: CORS });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/mcp") return handleMcp(request, env);
    if (url.pathname === "/") {
      return Response.json({
        nombre: SERVER_INFO.name,
        mcp: `${url.origin}/mcp`,
        herramientas: TOOLS.map((t) => t.name),
        precios_configurados: Boolean(env?.SALES_CHANNEL_TOKEN),
      });
    }
    return new Response("Not Found", { status: 404 });
  },
};
