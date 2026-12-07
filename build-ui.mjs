// Empaqueta ui/app.js dentro de ui/index.html y lo deja como string en src/ui.generated.js.
// Correr con `npm run build:ui` cada vez que cambie algo en ui/.
import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";

const { outputFiles } = await build({
  entryPoints: ["ui/app.js"],
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  write: false,
  legalComments: "none",
});

const js = outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const html = (await readFile("ui/index.html", "utf8")).replace(
  "<script>/*__APP_JS__*/</script>",
  () => `<script type="module">${js}</script>`
);

await writeFile(
  "src/ui.generated.js",
  `// Archivo generado por build-ui.mjs. No editar a mano.\nexport default ${JSON.stringify(html)};\n`
);
console.log(`ui.generated.js: ${(html.length / 1024).toFixed(1)} KB`);
