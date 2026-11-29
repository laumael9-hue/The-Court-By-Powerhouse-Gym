/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script, CommonJS on purpose */
// Phone + desktop smoke check. Run: npm run build && npx next start -p 3100, then node scripts/check-landing.cjs
// Fails if the demo banner, noindex, styles or 44px tap targets are missing, the page scrolls sideways,
// any content stays invisible after scrolling (stuck animation), the console shows errors,
// or the phone sticky Book now bar never appears.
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
      const errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      await p.goto('http://localhost:' + (process.env.PORT || 3100) + '' + route, { waitUntil: 'load' });
      await p.waitForTimeout(2500); // not 'networkidle': the Turnstile widget on /book keeps the network busy
      // Scroll down like a user so scroll-triggered animations run, then wait for them to finish.
      const stickySeen = await p.evaluate(async () => {
        let seen = false;
        for (let y = 0; y < document.body.scrollHeight; y += 300) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 120));
          if ([...document.querySelectorAll('.fixed.bottom-0 a')].some((a) => a.textContent.includes('Book now'))) seen = true;
        }
        return seen;
      });
      await p.waitForTimeout(1500);
      const r = await p.evaluate(() => ({
        banner: document.body.innerText.includes('Portfolio demo. Not the official Powerhouse Gym booking site.'),
        robots: document.querySelector('meta[name=robots]')?.content,
        styled: getComputedStyle(document.body).backgroundColor === 'rgb(11, 11, 12)',
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        smallTargets: [...document.querySelectorAll('a,button')].filter(e => { const b = e.getBoundingClientRect(); return b.height > 0 && b.height < 44; }).map(e => e.textContent.trim().slice(0,30)),
        // Anything still invisible after scrolling means an animation got stuck
        hidden: [...document.querySelectorAll('main h1, main h2, main h3, main p, main li')].filter((e) => parseFloat(getComputedStyle(e).opacity) < 0.99 || parseFloat(getComputedStyle(e.closest('[style*=opacity]') || e).opacity) < 0.99).map((e) => e.textContent.trim().slice(0, 30)),
        owner: document.body.innerText.toLowerCase().includes('available pa ba?') && document.body.innerText.toLowerCase().includes('messages at 11 pm.'),
      }));
      r.errors = errors;
      r.stickySeen = stickySeen;
      console.log(name, route, JSON.stringify(r));
      if (r.hidden.length || errors.length) ok = false;
      if (name === 'phone' && route === '/' && !stickySeen) ok = false; // sticky Book now bar must appear on phones
      if (!r.banner || !r.robots?.includes('noindex') || r.overflow || !r.styled || r.smallTargets.length) ok = false;
      const file = `${out}/m1-${name}${route === '/' ? '-home' : '-book'}.png`;
      await p.evaluate(() => window.scrollTo(0, 0));
      await p.waitForTimeout(300);
      await p.screenshot({ path: file, fullPage: route === '/' });
    }
  }
  await b.close();
  console.log(ok ? 'ALL CHECKS PASS' : 'CHECKS FAILED');
  process.exitCode = ok ? 0 : 1; // non-zero so CI or scripts can catch a failure
})();
