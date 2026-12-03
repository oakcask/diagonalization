// OGP バナーを public/ogp.png に書き出す: pnpm ogp
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const src = new URL('./index.html', import.meta.url);
const out = new URL('../../public/ogp.png', import.meta.url);
const size = { width: 1200, height: 630 };

const browser = await chromium.launch();
try {
  // 2倍で描いてから縮める
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => console.error(e.stack));
  await page.goto(src.href, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  const big = (await page.screenshot()).toString('base64');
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
}
