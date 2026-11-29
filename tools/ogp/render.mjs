// OGP バナーを public/ogp.png に書き出す: pnpm ogp
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const out = new URL('../../public/ogp.png', import.meta.url);
const size = { width: 1200, height: 630 };

const server = await createServer({ server: { port: 0 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  // 2倍で描いてから縮める
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => console.error(e.stack));
  await page.goto(new URL('tools/ogp/index.html', server.resolvedUrls.local[0]).href);
  await page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 120000 });
  await page.evaluate(() => document.fonts.ready);
  const big = (await page.screenshot({ timeout: 120000 })).toString('base64');
  const small = await page.evaluate(
    async ({ big, width, height }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${big}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, width, height);
      return c.toDataURL('image/png').split(',')[1];
    },
    { big, ...size },
  );
  await writeFile(out, Buffer.from(small, 'base64'));
} finally {
  await browser.close();
  await server.close();
}
