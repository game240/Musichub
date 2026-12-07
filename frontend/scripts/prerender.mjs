import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const ssrOutDir = path.join(rootDir, 'dist-ssr');
const indexHtmlPath = path.join(distDir, 'index.html');
const rootMarker = '<div id="root"></div>';

async function prerender() {
  const template = await fs.readFile(indexHtmlPath, 'utf-8');
  if (!template.includes(rootMarker)) {
    throw new Error(`Could not find ${rootMarker} in ${indexHtmlPath}`);
  }

  try {
    await build({
      root: rootDir,
      logLevel: 'silent',
      build: {
        ssr: path.join(rootDir, 'src', 'entry-prerender.tsx'),
        outDir: ssrOutDir,
        emptyOutDir: true,
        rollupOptions: {
          output: {
            format: 'esm',
            entryFileNames: 'entry-prerender.mjs',
          },
        },
      },
    });

    const ssrEntryUrl = pathToFileURL(path.join(ssrOutDir, 'entry-prerender.mjs')).href;
    const { renderLandingHtml } = await import(ssrEntryUrl);
    const renderedHtml = renderLandingHtml();

    if (!renderedHtml || typeof renderedHtml !== 'string') {
      throw new Error('Prerender output was empty');
    }

    const finalHtml = template.replace(rootMarker, `<div id="root">${renderedHtml}</div>`);
    await fs.writeFile(indexHtmlPath, finalHtml, 'utf-8');
    console.log(`Prerendered landing page into dist/index.html (${renderedHtml.length} chars)`);
  } finally {
    await fs.rm(ssrOutDir, { recursive: true, force: true });
  }
}

prerender().catch((error) => {
  console.error('Prerender failed:', error);
  process.exit(1);
});
