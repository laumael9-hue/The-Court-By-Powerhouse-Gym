/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script, CommonJS on purpose */
// Phone + desktop smoke check. Run: npm run build && npx next start -p 3100, then node scripts/check-landing.cjs
// Fails if the demo banner, noindex, styles or 44px tap targets are missing, or the page scrolls sideways.
// Uses the Playwright + Chromium preinstalled globally in the dev container (not a devDependency,
// because a second Playwright version would not find that browser).
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const out = require('path').resolve(__dirname, '../docs/screenshots');
  let ok = true;
  for (const [name, vp] of [['phone', { width: 375, height: 812 }], ['desktop', { width: 1280, height: 800 }]]) {
    const p = await b.newPage({ viewport: vp, deviceScaleFactor: 2 });
    for (const route of ['/', '/book']) {
      await p.goto('http://localhost:' + (process.env.PORT || 3100) + '' + route, { waitUntil: 'networkidle' });
      const r = await p.evaluate(() => ({
        banner: document.body.innerText.includes('Portfolio demo. Not the official Powerhouse Gym booking site.'),
        robots: document.querySelector('meta[name=robots]')?.content,
        styled: getComputedStyle(document.body).backgroundColor === 'rgb(11, 11, 12)',
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        smallTargets: [...document.querySelectorAll('a,button')].filter(e => { const b = e.getBoundingClientRect(); return b.height > 0 && b.height < 44; }).map(e => e.textContent.trim().slice(0,30)),
        owner: document.body.innerText.toLowerCase().includes('available pa ba?') && document.body.innerText.toLowerCase().includes('messages at 11 pm.'),
      }));
      console.log(name, route, JSON.stringify(r));
      if (!r.banner || !r.robots?.includes('noindex') || r.overflow || !r.styled || r.smallTargets.length) ok = false;
      const file = `${out}/m1-${name}${route === '/' ? '-home' : '-book'}.png`;
      await p.screenshot({ path: file, fullPage: route === '/' });
    }
  }
  await b.close();
  console.log(ok ? 'ALL CHECKS PASS' : 'CHECKS FAILED');
  process.exitCode = ok ? 0 : 1; // non-zero so CI or scripts can catch a failure
})();
