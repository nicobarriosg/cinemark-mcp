// MCP de Cinemark Chile sobre Cloudflare Workers.
// Usa el SDK oficial de MCP (@modelcontextprotocol/server) con el handler sin estado de
// Cloudflare (agents/mcp/server), el mismo esquema que steam-mcp.

import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { cartelera, funciones, listarCines, precios } from "./cinemark.js";

const readOnly = { readOnlyHint: true, openWorldHint: true, destructiveHint: false };

const ok = (data) => ({ content: [{ type: "text", text: JSON.stringify(data) }] });
const fail = (e) => ({ content: [{ type: "text", text: String(e?.message ?? e) }], isError: true });
const safe = (fn) => async (args) => {
  try {
    return ok(await fn(args));
  } catch (e) {
    return fail(e);
  }
};

function createServer() {
  const server = new McpServer(
    { name: "cinemark-chile", version: "1.1.0" },
    {
      instructions:
        "Flujo típico: listar_cines → cartelera → funciones → precios. Precios en pesos chilenos (CLP); horas en hora de Chile.",
    }
  );

  server.registerTool(
    "listar_cines",
    {
      title: "Cinemark: cines",
      description: "Lista los cines Cinemark de Chile con su id, ciudad y dirección. El id se usa en las demás herramientas.",
      inputSchema: z.object({
        buscar: z.string().optional().describe("Filtra por nombre, ciudad o dirección (ej: 'Alto Las Condes', 'Viña')."),
      }),
      annotations: readOnly,
    },
    safe(listarCines)
  );

  server.registerTool(
    "cartelera",
    {
      title: "Cinemark: cartelera",
      description: "Películas en cartelera (todo Chile o de un cine). Devuelve el pelicula_id que pide 'funciones'.",
      inputSchema: z.object({
        cine_id: z.number().int().optional().describe("Id del cine (de listar_cines)."),
        buscar: z.string().optional().describe("Filtra por título."),
      }),
      annotations: readOnly,
    },
    safe(cartelera)
  );

  server.registerTool(
    "funciones",
    {
      title: "Cinemark: funciones",
      description:
        "Horarios de una película en uno o varios cines, con butacas disponibles. Devuelve el sesion_id que pide 'precios'.",
      inputSchema: z.object({
        pelicula_id: z.string().min(1).describe("pelicula_id de 'cartelera'."),
        cine_ids: z.array(z.number().int()).min(1).max(25).describe("Ids de cines (de listar_cines)."),
        fecha: z.string().optional().describe("YYYY-MM-DD en hora de Chile, o 'hoy'. Sin ella trae todas las fechas."),
      }),
      annotations: readOnly,
    },
    safe(funciones)
  );

  server.registerTool(
    "precios",
    {
      title: "Cinemark: precios",
      description: "Precios de las entradas de una función (general, promociones bancarias, etc.), en pesos chilenos.",
      inputSchema: z.object({
        cine_id: z.number().int().describe("Id del cine."),
        sesion_id: z.union([z.string(), z.number()]).describe("sesion_id de 'funciones'."),
      }),
      annotations: readOnly,
    },
    safe((args) => precios(args, env.SALES_CHANNEL_TOKEN || "WWW"))
  );

  return server;
}

const mcp = createMcpHandler(createServer, { route: "/mcp" });

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/") {
      return Response.json({
        nombre: "cinemark-chile",
        mcp: `${url.origin}/mcp`,
        herramientas: ["listar_cines", "cartelera", "funciones", "precios"],
      });
    }
    return mcp(request, env, ctx);
  },
};
