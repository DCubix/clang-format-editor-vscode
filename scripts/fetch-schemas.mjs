// Downloads the SchemaStore schemas into schemas/. Run with: npm run fetch-schemas
import { writeFile } from 'node:fs/promises';

const files = {
  'clang-format.json': 'https://json.schemastore.org/clang-format-21.x.json',
  'clang-tidy.json': 'https://json.schemastore.org/clang-tidy.json',
  'clangd.json': 'https://json.schemastore.org/clangd.json',
};

for (const [name, url] of Object.entries(files)) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  await writeFile(new URL(`../schemas/${name}`, import.meta.url), await res.text());
  console.log(`schemas/${name} <- ${url}`);
}
