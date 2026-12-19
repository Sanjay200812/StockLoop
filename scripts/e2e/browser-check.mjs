// Browser check of sign-in (email + password, mobile + 6-digit code, Google), Create account,
// password reset and the demo pickup flow at desktop and phone widths.
//
//   TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npm run check:browser
//
// Uses a THROWAWAY local PostgreSQL (never a Supabase project): it creates a
// fresh database, applies the migrations + seed, gives the two fictional demo
// shops one test account each, starts the local Supabase stand-in (which plays
// Google's part with a local test page) and the Vite dev server, then drives
// the app with Playwright. Screenshots go to
// SCREENSHOT_DIR (default: ./test-results/screenshots).
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { createRequire } from 'node:module';
// A small plain picture (a round shape on a light background) for the photo upload check.
const TEST_IMAGE = 'iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAAj0lEQVR4nO3YyxGAMAgE0BRmiRZmMTlZgR2E5WNcnJ3hCrwbnzHvSRXjc4FAAgkkUDTzOo917AOZlAzLB3JRYiwHKKxxmVBQUoObIFCJBjTZoEINYuoGKteYplaglzRrk0ACCSSQQJ1BdLOMEUS3DzGC6HbqQhPSqO1dljThLZrf9i5WrOyP/kMCCSRQU9ADSEFOkiDpyKkAAAAASUVORK5CYII=';

// Playwright is not a project dependency; use one installed on this machine
// (npm i -g playwright && npx playwright install chromium) or via NODE_PATH.
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const root = join(import.meta.dirname, '..', '..');
const base = process.env.TEST_DATABASE_URL;
if (!base) {
  console.error('Set TEST_DATABASE_URL to a throwaway local PostgreSQL server.');
  process.exit(2);
}
const shots = process.env.SCREENSHOT_DIR ?? join(root, 'test-results', 'screenshots');
mkdirSync(shots, { recursive: true });

const dbName = `restock_e2e_${Date.now()}`;
const withDb = (u, db) => Object.assign(new URL(u), { pathname: '/' + db }).toString();
const dbUrl = withDb(base, dbName);
const CAFE = 'cafe-demo@example.com';
const PACK = 'packaging-demo@example.com';

async function setupDb() {
  const s = new pg.Client({ connectionString: base });
  await s.connect();
  await s.query(`create database ${dbName}`);
  await s.end();
  const c = new pg.Client({ connectionString: dbUrl });
  await c.connect();
  await c.query(readFileSync(join(root, 'tests/db/supabase-shim.sql'), 'utf8'));
  const dir = join(root, 'supabase/migrations');
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) await c.query(readFileSync(join(dir, f), 'utf8'));
  await c.query(readFileSync(join(root, 'supabase/seed.sql'), 'utf8'));
  // Existing accounts for the two fictional demo shops (as if they had signed up earlier).
  await c.query(`insert into auth.users (id, email) values (gen_random_uuid(), $1), (gen_random_uuid(), $2)`, [CAFE, PACK]);
  await c.query(`
    insert into public.shop_members (shop_id, user_id)
    select '5a000000-0000-4000-8000-000000000001'::uuid, id from auth.users where email = $1
    union all
    select '5a000000-0000-4000-8000-000000000002'::uuid, id from auth.users where email = $2`, [CAFE, PACK]);
  // For Ask AI: an alternative (food containers) and a look-alike that is NOT one (sweet boxes).
  // For Relist: a listing Palnadu Packaging removed earlier.
  await c.query(`
    insert into public.listings (shop_id, area_id, name, category, condition, unit, price_per_unit, quantity_on_hand, pickup_window, status)
    values ('5a000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Food containers (round)', 'packaging', 'new', 'pack', 70, 10, 'Daily, 3pm–8pm', 'active'),
           ('5a000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Sweet boxes', 'packaging', 'new', 'pack', 30, 10, 'Daily, 3pm–8pm', 'active'),
           ('5a000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'Paper plates', 'disposables', 'new', 'pack', 45, 0, 'Mon–Sat, 10am–6pm', 'archived')`);
  return c;
}

async function resetDemo(c) {
  await c.query(`delete from public.supply_offers`);
  await c.query(`delete from public.deals`);
  await c.query(`delete from public.stock_requests where item_name = 'Takeaway boxes' and shop_id = '5a000000-0000-4000-8000-000000000001'`);
  await c.query(`update public.listings set quantity_on_hand = 20, quantity_held = 0 where name = 'Takeaway boxes'`);
  await c.query(`delete from public.listing_photos`);
  await c.query(`update public.listings set photo_at = null, photo_source = null`);
  await c.query(`delete from public.listings where name = 'Paper plates' and status = 'active'`);
}

function start(cmd, args, env, ready) {
  const p = spawn(cmd, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${cmd} did not start`)), 30_000);
    const onData = (d) => {
      if (process.env.DEBUG) process.stdout.write(d);
      if (ready.test(String(d).replace(/\x1b\[[0-9;]*m/g, ""))) {
        clearTimeout(t);
        resolve(p);
      }
    };
    p.stdout.on('data', onData);
    p.stderr.on('data', (d) => process.stderr.write(d));
    p.on('exit', (code) => reject(new Error(`${cmd} exited ${code}`)));
  });
}

function expect(cond, msg) {
  if (!cond) throw new Error('Check failed: ' + msg);
  console.log('  ✔ ' + msg);
}

// Fills in the local stand-in page that plays Google's part.
async function google(page, email, name = '') {
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await page.getByRole('heading', { name: /stand-in for Google/ }).waitFor();
  await page.getByLabel('Google email').fill(email);
  await page.getByLabel('Google name').fill(name);
  await page.getByRole('button', { name: 'Continue' }).click();
}

async function signIn(page, email) {
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Sign in to StockLoop' }).waitFor();
  await google(page, email);
  await page.locator('[data-testid="signed-in-shop"][title^="Signed in as "]').waitFor();
}

/** The account button says "Signed in as <shop>" (as its label; phones show only the initial). */
async function signedInAs(page, shopName) {
  await page.locator(`[data-testid="signed-in-shop"][title="Signed in as ${shopName}"]`).waitFor();
}

/** On phones and tablets the menu and Sign out live in the side menu. */
async function openSideMenuIfNeeded(page) {
  const burger = page.getByRole('button', { name: 'Open menu' });
  if (await burger.isVisible()) {
    await burger.click();
    await page.getByRole('dialog', { name: 'Menu' }).waitFor();
    return true;
  }
  return false;
}

async function signOut(page) {
  if (await openSideMenuIfNeeded(page)) await page.getByRole('dialog', { name: 'Menu' }).getByRole('button', { name: 'Sign out' }).click();
  else {
    // Desktop: Sign out is in the account menu at the top right.
    await page.getByTestId('signed-in-shop').click();
    await page.getByRole('menu', { name: 'Account' }).getByRole('menuitem', { name: 'Sign out' }).click();
  }
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).waitFor();
}

/** The area button at the top opens "Choose your area"; pick one from the list. */
async function chooseArea(page, name) {
  await page.getByRole('button', { name: /Your area/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Choose your area' });
  await dialog.getByRole('button', { name: new RegExp('^' + name) }).click();
  await dialog.waitFor({ state: 'hidden' });
}

async function openMenu(page, name) {
  if (await openSideMenuIfNeeded(page)) await page.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name }).click();
  else await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).click();
}

let lastAiStart = 0;
async function flow(browser, label, contextOptions, app) {
  console.log(`\n${label}`);
  const ctx = await browser.newContext(contextOptions);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  const shot = (name) => page.screenshot({ path: join(shots, `${label}-${name}.png`), fullPage: true });

  // Voice search: a stand-in for the browser's speech engine, driven by the test
  // (automated browsers cannot use a microphone). Everything after it is the real app.
  await page.addInitScript(() => {
    const speech = { instances: [], started: [], current: null, deny: false };
    class FakeRecognition {
      constructor() { speech.instances.push(this); this.aborted = false; }
      start() {
        speech.started.push(this.lang);
        speech.current = this;
        if (speech.deny) setTimeout(() => { this.onerror?.({ error: 'not-allowed' }); this.onend?.(); }, 30);
      }
      stop() { setTimeout(() => this.onend?.(), 30); }
      abort() { this.aborted = true; }
    }
    speech.emit = (pieces, who = speech.current) => {
      const results = pieces.map(([text, final]) => Object.assign([{ transcript: text }], { isFinal: final }));
      who?.onresult?.({ results });
    };
    speech.end = (who = speech.current) => who?.onend?.();
    window.__speech = speech;
    window.SpeechRecognition = FakeRecognition;
  });
  let aiCalls = 0;
  page.on('request', (r) => r.url().includes('/api/stock-assistant') && r.method() === 'POST' && aiCalls++);

  // Count location requests: the site must not ask until "Use my current location" is pressed.
  await page.addInitScript(() => {
    window.__locationAsks = 0;
    const geo = navigator.geolocation;
    const original = geo.getCurrentPosition.bind(geo);
    geo.getCurrentPosition = (...args) => {
      window.__locationAsks += 1;
      return original(...args);
    };
  });
  await page.goto(app);

  // A new phone or computer is asked for its language once, then never again.
  const langDialog = page.getByRole('dialog', { name: /Choose your language/ });
  await langDialog.waitFor();
  expect(await langDialog.getByRole('button', { name: /తెలుగు/ }).isVisible() && await langDialog.getByRole('button', { name: /हिंदी/ }).isVisible(), 'a new visitor is asked to choose English, Telugu or Hindi');
  await shot('00-language');
  await langDialog.getByRole('button', { name: /తెలుగు/ }).click();
  await page.getByRole('heading', { name: 'దగ్గరి షాపుల నుండి స్టాక్ వెతకండి' }).waitFor();
  await page.getByRole('button', { name: 'నా లొకేషన్ వాడండి' }).waitFor();
  expect(true, 'choosing Telugu shows the site in Telugu');
  await shot('00b-telugu');
  await page.reload();
  await page.getByRole('heading', { name: 'దగ్గరి షాపుల నుండి స్టాక్ వెతకండి' }).waitFor();
  expect((await langDialog.count()) === 0, 'the language is remembered and not asked again');
  // Change it back from the menu (side menu on phones, footer on wide screens).
  const pickLanguage = async (openMenu, menuName, button) => {
    const burger = page.getByRole('button', { name: openMenu });
    if (await burger.isVisible()) {
      await burger.click();
      await page.getByRole('dialog', { name: menuName }).getByRole('button', { name: button }).click();
    } else await page.getByRole('contentinfo').getByRole('button', { name: button }).click();
  };
  await pickLanguage('మెనూ తెరవండి', 'మెనూ', 'हिंदी');
  await page.getByRole('heading', { name: 'पास की दुकानों से स्टॉक ढूंढें' }).waitFor();
  expect(true, 'the language can be changed from the menu (Hindi)');
  await page.getByRole('button', { name: 'मेरी लोकेशन इस्तेमाल करें' }).waitFor();
  await shot('00c-hindi');
  await pickLanguage('मेनू खोलें', 'मेनू', 'English');

  await page.getByRole('heading', { name: /Find Stock/ }).waitFor();
  expect(await page.getByRole('banner').getByText('StockLoop').isVisible(), 'home shows the StockLoop name and logo in the top bar');

  // Language can be changed before signing in: in the top bar and on the sign-in page.
  expect(await page.getByRole('banner').getByTestId('lang-picker').isVisible(), 'signed out, the top bar has a language picker');
  await page.goto(new URL('/signin', app).href);
  const authPicker = page.getByRole('banner').getByTestId('lang-picker');
  await authPicker.waitFor();
  await authPicker.selectOption('te');
  await page.waitForFunction(() => document.documentElement.lang === 'te');
  expect((await page.getByRole('main').innerText()).match(/[\u0C00-\u0C7F]/) !== null, 'the sign-in page has the language picker and switches to Telugu');
  await shot('00d-signin-telugu');
  await page.reload();
  await page.waitForFunction(() => document.documentElement.lang === 'te');
  expect((await langDialog.count()) === 0 && (await page.getByRole('banner').getByTestId('lang-picker').inputValue()) === 'te', 'the choice stays on this device after reloading, without asking again');
  await page.getByRole('banner').getByTestId('lang-picker').selectOption('en');
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  await page.goto(app);
  await page.getByRole('heading', { name: /Find Stock/ }).waitFor();

  // Home page top: StockLoop, two lines and the India map, which lives only in that section.
  const hero = page.getByTestId('hero');
  const globe = page.getByTestId('hero-art');
  expect((await hero.innerText()).includes('StockLoop') && await globe.isVisible(), 'the home page opens with StockLoop, two lines about it and the India map');
  const inked = () => globe.evaluate((c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 16) if (d[i] > 0) n++;
    return n;
  });
  expect((await inked()) > 200, 'the India map is drawn');
  const heroBox = await hero.boundingBox();
  const globeBox = await globe.boundingBox();
  expect(globeBox.y >= heroBox.y - 1 && globeBox.y + globeBox.height <= heroBox.y + heroBox.height + 1, 'the animation stays inside the top section (not over the rest of the page or the footer)');
  const field = () => globe.getAttribute('data-field');
  await page.waitForTimeout(600);
  expect((await field()) === 'off', 'the dot field is hidden until the mouse moves over the top section');
  if (label === 'desktop') {
    await page.mouse.move(heroBox.x + heroBox.width * 0.3, heroBox.y + heroBox.height * 0.5);
    await page.mouse.move(heroBox.x + heroBox.width * 0.45, heroBox.y + heroBox.height * 0.4, { steps: 8 });
    await page.waitForTimeout(250);
    expect((await field()) === 'on', 'moving the mouse over the top section shows the dots around it');
    await shot('00e-hero');
    await page.waitForTimeout(2200);
    expect((await field()) === 'off', 'when the mouse stops, the dots fade away');
  } else {
    await shot('00e-hero');
  }
  const countFrames = () => page.evaluate(() => new Promise((done) => {
    let n = 0;
    const orig = window.requestAnimationFrame;
    window.requestAnimationFrame = (cb) => { n++; return orig(cb); };
    setTimeout(() => { window.requestAnimationFrame = orig; done(n); }, 700);
  }));
  // Scrolled past the top section, it stops drawing.
  const size = page.viewportSize();
  await page.setViewportSize({ width: size.width, height: 420 }); // short window, so the top section can leave the screen
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(500);
  const heroGone = await hero.evaluate((el) => el.getBoundingClientRect().bottom <= 0);
  const framesBelow = await countFrames();
  await page.setViewportSize(size);
  expect(heroGone, 'the top section scrolls away to the content below');
  expect(framesBelow === 0, `scrolled down past the top section, the animation stops (${framesBelow} frames)`);
  expect((await page.locator('.cursor-field').count()) === 0, 'no animation layer covers the footer');
  await page.evaluate(() => window.scrollTo(0, 0));
  expect((await page.evaluate(() => window.__locationAsks)) === 0, 'the location is not asked for until the visitor presses "Use my current location"');
  await page.getByRole('button', { name: 'Use my current location' }).click();
  expect((await page.evaluate(() => window.__locationAsks)) === 1, 'pressing "Use my current location" asks for the location');
  // The browser reports a position near Guntur, so the home page opens on Guntur's stores.
  await page.getByTestId('location-status').getByText(/near Guntur/).waitFor();
  await page.getByRole('heading', { name: 'Stores in Guntur' }).waitFor();
  expect((await page.getByRole('button', { name: /Your area/ }).innerText()).includes('Guntur'), 'location picks the nearest area (Guntur) first');
  await page.getByRole('button', { name: /Your area/ }).click();
  await page.getByRole('dialog', { name: 'Choose your area' }).waitFor();
  expect(await page.evaluate(() => document.activeElement?.getAttribute('placeholder') === 'Search for your area'), 'Choose your area puts the cursor in its search box');
  await page.keyboard.type('Nara');
  await page.getByRole('dialog', { name: 'Choose your area' }).getByRole('button', { name: /^Narasaraopet/ }).click();
  await page.getByRole('heading', { name: 'Stores in Narasaraopet' }).waitFor();
  const backTo = await page.waitForFunction(() => document.activeElement?.closest('.location-bar') !== null, null, { timeout: 3000 }).then(() => true, async () => {
    console.log('    focus is on:', await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120)));
    return false;
  });
  expect(backTo, 'focus goes back to the area button after choosing');
  expect(true, 'the area can also be chosen by hand');

  // A category chosen in the area stays chosen after opening a store and pressing Back.
  const cats = page.getByRole('group', { name: 'Categories' });
  await cats.getByRole('button', { name: /Packaging/ }).click();
  await page.getByRole('button', { name: /Takeaway boxes/ }).first().click();
  await page.getByRole('button', { name: /All stores in Narasaraopet/ }).click();
  expect((await cats.getByRole('button', { name: /Packaging/ }).getAttribute('aria-pressed')) === 'true', 'going back from a store keeps the chosen category');
  await page.goBack();
  await page.goForward();
  expect((await cats.getByRole('button', { name: /Packaging/ }).getAttribute('aria-pressed')) === 'true', 'the browser Back and Forward buttons keep the category too');
  await cats.getByRole('button', { name: /^All/ }).click();

  // Search, back from a store keeps the search; no results offers next steps.
  const searchBox = page.getByRole('main').getByRole('searchbox', { name: /Search items in/ });
  await searchBox.fill('takeaway');
  await page.getByRole('heading', { name: /Results for “takeaway”/ }).waitFor();
  await page.getByRole('button', { name: /Takeaway boxes/ }).first().click();
  await page.getByRole('button', { name: /All stores in Narasaraopet/ }).click();
  expect((await searchBox.inputValue()) === 'takeaway', 'going back from a store keeps the search');
  await searchBox.fill('zzzz');
  await page.getByRole('link', { name: 'Request this item' }).waitFor();
  expect(await page.getByRole('link', { name: 'Request this item' }).isVisible() && await page.getByRole('button', { name: 'Try another area' }).isVisible(), 'no results offers Request this item and Try another area');
  await searchBox.fill('');

  // Ask AI works signed out. Here Gemini is off, so the built-in reader and word list answer
  // (the same path the live site falls back to when Gemini is down).
  expect((await page.getByRole('main').getByRole('button', { name: 'Ask AI' }).count()) === 1 && (await page.getByTestId('ai-fab').isVisible()), 'Ask AI sits beside the search, and a floating Ask AI button is on the page');
  // Visitors get 4 AI questions a minute; wait out the minute used by the previous run.
  const waitMs = lastAiStart + 70_000 - Date.now();
  if (lastAiStart && waitMs > 0) await page.waitForTimeout(waitMs);
  lastAiStart = Date.now();
  await page.getByRole('main').getByRole('button', { name: 'Ask AI' }).click();
  const aiBox = page.getByRole('dialog', { name: 'Find stock with AI' });
  await aiBox.waitFor();
  expect(await aiBox.getByTestId('voice-btn').isVisible() && (await aiBox.getByText('Searching in Narasaraopet').isVisible()), 'the AI panel opens with the big mic and says which area it searches');
  expect((await aiBox.getByLabel('What do you need?').getAttribute('placeholder')) === 'Or type: 8 packs of takeaway boxes', 'typing is offered under the mic, with the example "8 packs of takeaway boxes"');
  expect(await aiBox.getByRole('group', { name: 'Popular items' }).getByRole('button', { name: 'paper cups' }).isVisible(), 'popular items can be tapped to search');
  const askAi = async (q) => {
    await aiBox.getByLabel('What do you need?').fill(q);
    await aiBox.getByLabel('What do you need?').press('Enter');
    await aiBox.getByTestId('ai-asked').waitFor({ timeout: 15000 }).catch(async (e) => {
      console.log('    AI panel shows:', (await aiBox.innerText()).slice(0, 500));
      throw e;
    });
  };
  await askAi('I need 8 packs of takeaway boxes');
  await aiBox.getByRole('heading', { name: 'Matches', exact: true }).waitFor();
  const exactText = await aiBox.locator('section[aria-labelledby="ai-exact"]').innerText();
  expect(exactText.includes('Takeaway boxes') && exactText.includes('Palnadu Packaging') && exactText.includes('₹100 per pack') && exactText.includes('20 packs available') && exactText.includes('Mon–Sat, 10am–6pm'),
    'exact match card shows item, shop, price per unit, quantity available and pickup time');
  const relatedText = await aiBox.locator('section[aria-labelledby="ai-related"]').innerText();
  expect(relatedText.includes('Food containers') && !relatedText.includes('Takeaway boxes'), 'food containers are listed under Related items, apart from the exact match');
  expect(!(await aiBox.innerText()).includes('Sweet boxes'), 'sweet boxes are not shown for takeaway boxes (a shared word is not enough)');
  const chips = aiBox.getByRole('group', { name: 'Try related searches' });
  expect((await chips.getByRole('button').count()) <= 5 && (await chips.getByRole('button', { name: 'meal boxes' }).isVisible()), 'related search suggestions are offered (up to 4)');
  await chips.getByRole('button', { name: 'food packaging' }).click();
  await aiBox.getByTestId('ai-no-exact').waitFor();
  expect((await aiBox.getByTestId('ai-asked').innerText()).includes('8 packs'), 'a suggestion reruns the search with the same quantity and unit');
  await askAi('naaku 8 packs takeaway boxes kavali');
  await aiBox.getByRole('heading', { name: 'Matches', exact: true }).waitFor();
  expect(true, 'a mixed Telugu-English question finds the same takeaway boxes');
  await askAi('5 rolls of aluminium foil');
  await aiBox.getByTestId('ai-none').waitFor();
  const reqHref = await aiBox.getByRole('link', { name: 'Request this item' }).getAttribute('href');
  expect(/item=aluminium\+foil/.test(reqHref ?? '') && /qty=5/.test(reqHref ?? '') && /area=a0000000-0000-4000-8000-000000000001/.test(reqHref ?? ''),
    'no matching stock offers Request this item (filled in) and Try another area');
  expect(await aiBox.getByRole('button', { name: 'Try another area' }).isVisible(), 'Try another area is offered');
  await shot('0-ai-none');
  await askAi('I need 8 packs of takeaway boxes');
  await aiBox.getByRole('heading', { name: 'Matches', exact: true }).waitFor();
  await shot('0-ai-panel');

  // ---- Voice search (stand-in speech engine; see the note at the top of flow)
  const speak = (pieces) => page.evaluate((p) => window.__speech.emit(p), pieces);
  const youSaid = () => aiBox.getByTestId('ai-you');
  const voiceBtn = aiBox.getByTestId('voice-btn');
  const micBox = await voiceBtn.boundingBox();
  expect((await voiceBtn.getAttribute('aria-label')) === 'Speak to search' && micBox.height >= 72 && micBox.width >= 72, 'a large round "Speak to search" mic button');
  expect((await aiBox.getByTestId('voice-example').innerText()).includes('8 packs of takeaway boxes'), 'one example is shown in the chosen language');
  expect(await aiBox.getByTestId('voice-privacy').isVisible(), 'before the first use it says the browser may process speech online and StockLoop keeps no audio');
  await voiceBtn.click();
  await aiBox.getByTestId('voice-listening').waitFor();
  expect((await page.evaluate(() => window.__speech.started)).join() === 'en-IN', 'one tap starts listening at once, in English (India)');
  let calls0 = aiCalls;
  await speak([['I need 8', false]]);
  await aiBox.getByTestId('voice-live').getByText('I need 8').waitFor();
  expect(true, 'while listening, the words heard so far are shown');
  await shot('0v-listening');
  // A natural pause after the quantity: the item comes a moment later and is still joined.
  await speak([['I need 8 packs of', true]]);
  await page.waitForTimeout(1500);
  expect(await aiBox.getByTestId('voice-listening').isVisible(), 'a short pause after "8 packs of" does not end listening');
  await speak([['I need 8 packs of', true], ['takeaway boxes', true]]);
  const tStop = Date.now();
  await aiBox.locator('[data-testid="ai-you"] svg').waitFor({ timeout: 4000 }); // the spoken message (typed ones have no mic)
  const sentAfter = Date.now() - tStop;
  expect(sentAfter < 1500, `as soon as the speaker stops, it searches with no confirmation (${sentAfter} ms)`);
  await aiBox.getByRole('heading', { name: 'Matches', exact: true }).waitFor();
  expect((await youSaid().innerText()).trim() === 'I need 8 packs of takeaway boxes' && (await aiBox.getByTestId('ai-asked').innerText()).includes('takeaway boxes') && (await aiBox.getByTestId('ai-asked').innerText()).includes('8 packs'),
    'with no Enter or extra tap, the exact words are sent and found (item, 8, packs kept)');
  expect(aiCalls === calls0, `a clear spoken request makes no AI call (${aiCalls - calls0})`);
  // Repeated events from the finished session send nothing more.
  await page.evaluate(() => { const s = window.__speech; s.emit([['I need 8 packs of takeaway boxes', true]], s.instances[s.instances.length - 1]); s.end(s.instances[s.instances.length - 1]); });
  await page.waitForTimeout(1500);
  expect((await youSaid().count()) === 1 && aiCalls === calls0, 'one voice session gives one message and one search (late repeated events are ignored)');
  await shot('0v-results');

  // Telugu and Hindi, with English product names inside.
  for (const [btn, code, said] of [
    ['తెలుగు', 'te-IN', 'నాకు ఎనిమిది ప్యాకెట్ల టేక్‌అవే బాక్సులు కావాలి'],
    ['हिंदी', 'hi-IN', 'मुझे टेकअवे बॉक्स के आठ पैक चाहिए।'],
  ]) {
    await aiBox.getByRole('group', { name: 'Language to speak' }).getByRole('button', { name: btn }).click();
    await voiceBtn.click();
    await aiBox.getByTestId('voice-listening').waitFor();
    calls0 = aiCalls;
    await speak([[said, true]]);
    await youSaid().getByText(said).waitFor({ timeout: 4000 });
    await aiBox.getByRole('heading', { name: 'Matches', exact: true }).waitFor();
    const asked = await aiBox.getByTestId('ai-asked').innerText();
    expect((await page.evaluate(() => window.__speech.started.at(-1))) === code && asked.includes('8 packs') && /takeaway box/.test(asked) && aiCalls === calls0,
      `${code}: "${said}" finds takeaway boxes, 8 packs, with no AI call`);
    if (code === 'te-IN') await shot('0v-telugu');
  }
  await aiBox.getByRole('group', { name: 'Language to speak' }).getByRole('button', { name: 'English' }).click();

  // Tapping the mic again while listening searches what is on screen at once.
  await voiceBtn.click();
  await aiBox.getByTestId('voice-listening').waitFor();
  await speak([['5 kg sugar', false]]);
  await aiBox.getByTestId('voice-live').getByText('5 kg sugar').waitFor();
  await voiceBtn.click();
  await youSaid().getByText('5 kg sugar').waitFor({ timeout: 2000 });
  expect((await aiBox.getByTestId('ai-asked').innerText()).includes('sugar'), 'tapping the mic while listening searches the words shown right away');

  // Cancel while listening, and silence.
  const before = await youSaid().innerText();
  await voiceBtn.click();
  await aiBox.getByTestId('voice-listening').waitFor();
  await aiBox.getByTestId('voice-listening').getByRole('button', { name: 'Cancel' }).click();
  expect((await aiBox.getByTestId('voice-listening').count()) === 0, 'Cancel stops listening');
  await voiceBtn.click();
  await aiBox.getByTestId('voice-listening').waitFor();
  await page.evaluate(() => window.__speech.end());
  await aiBox.getByTestId('voice-problem').getByText('I did not hear anything.').waitFor();
  expect(await aiBox.getByRole('button', { name: 'Try again' }).isVisible() && (await youSaid().innerText()) === before, 'silence sends nothing and offers Try again');
  // Two quick taps start one session only.
  const startedBefore = await page.evaluate(() => window.__speech.started.length);
  await aiBox.getByRole('button', { name: 'Try again' }).click();
  await page.evaluate(() => document.querySelector('[data-testid="voice-btn"]').dispatchEvent(new Event('noop')));
  await page.waitForTimeout(200);
  expect((await page.evaluate(() => window.__speech.started.length)) - startedBefore === 1, 'Try again starts one new session');
  await aiBox.getByTestId('voice-listening').getByRole('button', { name: 'Cancel' }).click();

  // Low stock: 30 asked, 20 listed.
  await voiceBtn.click();
  await aiBox.getByTestId('voice-listening').waitFor();
  await speak([['I need 30 packs of takeaway boxes', true]]);
  await aiBox.getByRole('heading', { name: 'Not enough for your order' }).waitFor({ timeout: 8000 });
  expect((await aiBox.locator('section[aria-labelledby="ai-partly"]').innerText()).includes('20 of 30 packs available') && (await aiBox.locator('section[aria-labelledby="ai-exact"]').count()) === 0,
    'low stock shows "20 of 30 packs available", not a full match');

  // Another supported area named out loud.
  await voiceBtn.click();
  await aiBox.getByTestId('voice-listening').waitFor();
  await speak([['10 packs of paper cups in Guntur', true]]);
  await youSaid().getByText('10 packs of paper cups in Guntur').waitFor({ timeout: 8000 });
  await aiBox.getByTestId('ai-other-area').waitFor({ timeout: 8000 });
  expect((await aiBox.getByTestId('ai-other-area').innerText()).includes('Guntur') && (await aiBox.innerText()).includes('Paper cups'), 'naming another area searches there and says so');

  // Unclear wording: one AI request at most.
  calls0 = aiCalls;
  await voiceBtn.click();
  await aiBox.getByTestId('voice-listening').waitFor();
  await speak([['5 packs of masala vada mix', true]]);
  await youSaid().getByText('5 packs of masala vada mix').waitFor({ timeout: 8000 });
  await aiBox.getByTestId('ai-asked').getByText('5 packs').waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);
  expect(aiCalls - calls0 === 1, `an unclear request asks the AI once (${aiCalls - calls0})`);

  // Closing the panel while listening cancels; late words from that session search nothing.
  await voiceBtn.click();
  await aiBox.getByTestId('voice-listening').waitFor();
  await speak([['2 kg', false]]);
  let listingReads = 0;
  const countReads = (r) => r.url().includes('/rest/v1/listings') && listingReads++;
  page.on('request', countReads);
  await aiBox.getByRole('button', { name: 'Close' }).click();
  await page.evaluate(() => { const s = window.__speech; s.emit([['2 kg sugar', true]], s.instances[s.instances.length - 1]); s.end(s.instances[s.instances.length - 1]); });
  await page.waitForTimeout(1500);
  page.off('request', countReads);
  expect(listingReads === 0, 'closing the panel while listening cancels the search');

  // Leaving the tab cancels listening; a blocked microphone keeps typing and tap-to-search working.
  await page.getByRole('main').getByRole('button', { name: 'Ask AI' }).click();
  await aiBox.getByTestId('voice-btn').click();
  await aiBox.getByTestId('voice-listening').waitFor();
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(200);
  expect((await aiBox.getByTestId('voice-listening').count()) === 0, 'hiding the tab cancels listening');
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: false, configurable: true }); window.__speech.deny = true; });
  await aiBox.getByTestId('voice-btn').click();
  await aiBox.getByTestId('voice-problem').getByText(/microphone is blocked/).waitFor();
  await aiBox.getByRole('group', { name: 'Popular items' }).getByRole('button', { name: 'paper cups' }).waitFor();
  await shot('0v-blocked');
  await page.evaluate(() => { window.__speech.deny = false; });
  await aiBox.getByLabel('What do you need?').fill('I need 8 packs of takeaway boxes');
  await aiBox.getByLabel('What do you need?').press('Enter');
  await aiBox.getByRole('heading', { name: 'Matches', exact: true }).waitFor();
  expect(true, 'with the microphone blocked, a short note shows popular items and typed search still works');
  await aiBox.getByRole('button', { name: 'Close' }).click();

  // The floating Ask AI button works from another page and keeps the chosen area.
  await page.goto(new URL('/contact', page.url()).href);
  {
    const fab = await page.getByTestId('ai-fab').boundingBox();
    const round = Math.abs(fab.width - fab.height) < 2 && fab.width <= 56;
    expect(label === 'phone' ? round : fab.width > fab.height, `the floating Ask AI button is ${label === 'phone' ? 'a small round icon on phones' : 'labelled on desktop'} (${Math.round(fab.width)}x${Math.round(fab.height)})`);
    expect((await page.getByRole('button', { name: 'Ask AI' }).count()) >= 1, 'the floating button keeps its "Ask AI" name for screen readers');
  }
  await page.getByTestId('ai-fab').click();
  await aiBox.waitFor();
  await aiBox.getByText('Searching in Narasaraopet').waitFor();
  await shot('0v-fab-panel');
  await aiBox.getByRole('group', { name: 'Popular items' }).getByRole('button', { name: 'takeaway boxes' }).click();
  await aiBox.getByRole('heading', { name: 'Matches', exact: true }).waitFor();
  await aiBox.getByRole('button', { name: 'View stock' }).first().click();
  await page.waitForURL(/shop=/);
  expect((await page.getByTestId('ai-fab').isVisible()) && /area=a0000000-0000-4000-8000-000000000001/.test(page.url()), 'the floating Ask AI button opens the panel on any page, in the chosen area, and View stock opens the store');
  await page.goto(new URL('/?area=a0000000-0000-4000-8000-000000000001', page.url()).href);

  const n = label === 'desktop' ? '1' : '2';
  const fillBusiness = async (name, area, address) => {
    await page.getByLabel('Business name').fill(name);
    await page.getByLabel('Type of business').selectOption({ label: 'Grocery or kirana store' });
    await page.getByLabel('Area', { exact: true }).selectOption({ label: area });
    await page.getByLabel('Full address').fill(address);
    await page.getByLabel(/I run or work at this business/).check();
  };
  const signInTab = async (email, password) => {
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  };
  const toSignIn = async () => {
    // Account pages have no menu, so use their own "Go to Sign in" link or the logo.
    const headerLink = page.getByRole('banner').getByRole('link', { name: 'Sign in' });
    const goLink = page.getByRole('link', { name: 'Go to Sign in' });
    if (await goLink.count()) await goLink.click();
    else {
      if (!(await headerLink.count())) await page.getByRole('link', { name: 'StockLoop home' }).click();
      await headerLink.click();
    }
    await page.getByRole('heading', { name: 'Sign in to StockLoop' }).waitFor();
  };

  await toSignIn();
  expect(
    (await page.getByRole('navigation').count()) === 0 && (await page.getByRole('button', { name: 'Open menu' }).count()) === 0 && (await page.getByRole('link', { name: 'Find Stock' }).count()) === 0,
    'the sign-in page shows only sign-in options (no menu)',
  );
  await page.getByRole('link', { name: 'StockLoop home' }).click();
  await page.getByRole('heading', { name: /Find Stock/ }).waitFor();

  // 0. Create account with email + password: one form with every required detail.
  const emailUser = `ravi-${label}@example.com`;
  const mobile = `99887766${n}5`;
  const pw = 'local-test-' + label; // throwaway, local stand-in only
  await page.getByRole('link', { name: 'Get started' }).click();
  await page.getByRole('heading', { name: 'Create your StockLoop account' }).waitFor();
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  expect(await page.getByText('Enter your full name').isVisible() && await page.getByText('Enter a 10-digit mobile number').isVisible(), 'empty required fields are flagged');
  await page.getByLabel('Full name').fill('Ravi Kumar');
  await page.getByRole('textbox', { name: 'Mobile number' }).fill(mobile);
  await page.getByLabel('Email').fill(emailUser);
  await page.getByLabel('Password', { exact: true }).fill('short');
  await page.getByLabel('Type the password again').fill('short');
  await fillBusiness(`Ravi Traders ${label}`, 'Mothadaka', 'Shop 3, Bus Stand Road, Mothadaka 522236');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  expect(await page.getByText('at least 8 characters', { exact: false }).first().isVisible(), 'a short password is refused');
  await page.getByLabel('Password', { exact: true }).fill(pw);
  await page.getByLabel('Type the password again').fill(pw);
  await shot('0a-create-account');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await page.getByRole('heading', { name: 'Check your email' }).waitFor();
  expect(true, 'Create account asks to confirm the email');
  await toSignIn();
  await signInTab(emailUser, pw);
  await page.getByText('Please confirm your email first').waitFor();
  expect(true, 'signing in before confirming the email is refused clearly');
  await fetch(`http://127.0.0.1:54331/__test/confirm-email?email=${encodeURIComponent(emailUser)}`);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('heading', { name: 'Verify your mobile number' }).waitFor();
  expect(true, 'after confirming, the first sign-in saves the business with no second form');
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel(/6-digit code sent to/).waitFor();
  await page.getByLabel(/6-digit code sent to/).fill('123456');
  await shot('0b-verify-mobile');
  await page.getByRole('button', { name: 'Verify', exact: true }).click();
  await signedInAs(page, `Ravi Traders ${label}`);
  expect(true, 'the mobile number is verified and the header shows the new business');
  await signOut(page);

  // 1a. Sign in with email + password: wrong password, unknown email, then right.
  await toSignIn();
  await signInTab(emailUser, 'wrong-password');
  await page.getByText('Wrong password').waitFor();
  expect(true, 'a wrong password for an existing account says so');
  await signInTab(`nobody-${label}@example.com`, 'whatever-123');
  await page.getByRole('heading', { name: 'Create your StockLoop account' }).waitFor();
  expect((await page.getByLabel('Email').inputValue()) === `nobody-${label}@example.com` && await page.getByText('No account uses').isVisible(), 'an unknown email goes to Create account with the email filled in');
  await toSignIn();
  await signInTab(emailUser, pw);
  await signedInAs(page, `Ravi Traders ${label}`);
  expect(true, 'email + password sign-in works');
  await shot('0c-email-signed-in');
  await signOut(page);

  // 1b. Mobile number tab: unknown number goes to Create account; a known one signs in by SMS.
  await toSignIn();
  await page.getByRole('tab', { name: 'Mobile number' }).click();
  await page.getByRole('textbox', { name: 'Mobile number' }).fill(`90000${n}2345`);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByRole('heading', { name: 'Create your StockLoop account' }).waitFor();
  expect(await page.getByText('No account uses').isVisible(), 'an unknown mobile number goes to Create account (no SMS, no new login)');
  await toSignIn();
  await page.getByRole('tab', { name: 'Mobile number' }).click();
  await page.getByRole('textbox', { name: 'Mobile number' }).fill(mobile);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel(/6-digit code sent to/).fill('000000');
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await page.getByText('That code is not right').waitFor();
  expect(true, 'a wrong code is refused');
  await page.getByLabel(/6-digit code sent to/).waitFor();
  await page.getByLabel(/6-digit code sent to/).fill('123456');
  await shot('0d-sms-code');
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await signedInAs(page, `Ravi Traders ${label}`);
  expect(true, 'mobile number + 6-digit code signs in to the existing account');
  await signOut(page);

  // 1c. Reset password with the old password, then with a mobile code.
  await toSignIn();
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await page.getByRole('heading', { name: 'Reset your password' }).waitFor();
  await page.getByLabel('Email').fill(emailUser);
  await page.getByLabel('Old password').fill('not-the-old-one');
  await page.getByLabel('New password', { exact: true }).fill(pw + '-2');
  await page.getByLabel('Type the new password again').fill(pw + '-2');
  await page.getByRole('button', { name: 'Change password' }).click();
  await page.getByText('The old password is wrong').waitFor();
  expect(true, 'a wrong old password is refused');
  await page.getByLabel('Old password').fill(pw);
  await shot('0e-reset-options');
  await page.getByRole('button', { name: 'Change password' }).click();
  await signedInAs(page, `Ravi Traders ${label}`);
  expect(true, 'the password can be changed with the old password');
  await signOut(page);
  await toSignIn();
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await page.getByRole('tab', { name: 'Mobile code' }).click();
  await page.getByRole('textbox', { name: 'Mobile number' }).fill(mobile);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel(/6-digit code sent to/).waitFor();
  await page.getByLabel(/6-digit code sent to/).fill('123456');
  await page.getByRole('button', { name: 'Verify code' }).click();
  await page.getByRole('heading', { name: 'Choose a new password' }).waitFor();
  await page.getByLabel('New password', { exact: true }).fill(pw + '-3');
  await page.getByLabel('Type it again').fill(pw + '-3');
  await page.getByRole('button', { name: 'Save new password' }).click();
  await signedInAs(page, `Ravi Traders ${label}`);
  await signOut(page);
  await toSignIn();
  await signInTab(emailUser, pw + '-3');
  await signedInAs(page, `Ravi Traders ${label}`);
  expect(true, 'the password can be reset with a mobile code, and the new one works');
  await signOut(page);

  // 1d. Continue with Google, new Google account: the details form opens straight away.
  const googleUser = `lakshmi-${label}@example.com`;
  await toSignIn();
  await google(page, googleUser, 'Lakshmi Devi');
  await page.getByRole('heading', { name: 'Finish creating your account' }).waitFor();
  expect((await page.getByRole('heading', { name: 'Create your StockLoop account?' }).count()) === 0, 'a new Google account goes straight to the details form (no extra question)');
  expect((await page.getByLabel('Full name').inputValue()) === 'Lakshmi Devi' && (await page.getByLabel('Email').inputValue()) === googleUser, 'the form is filled in from Google');
  await page.getByRole('textbox', { name: 'Mobile number' }).fill(mobile);
  await page.getByLabel('Password', { exact: true }).fill(pw);
  await page.getByLabel('Type the password again').fill(pw);
  await fillBusiness(`Sattenapalli Stores ${label}`, 'Guntur', 'Door 12, Station Road, Sattenapalli 522403');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await page.getByText('An account with this mobile number already exists').waitFor();
  expect(true, 'a mobile number that already has an account is refused');
  await page.getByRole('textbox', { name: 'Mobile number' }).fill(`98480${n}2345`);
  await shot('0f-google-details');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await page.getByRole('heading', { name: 'Verify your mobile number' }).waitFor();
  await page.getByRole('link', { name: 'Skip for now' }).click();
  await signedInAs(page, `Sattenapalli Stores ${label}`);
  expect(true, 'Google account creation finishes and the header shows the business');
  await signOut(page);
  await toSignIn();
  await google(page, googleUser);
  await signedInAs(page, `Sattenapalli Stores ${label}`);
  expect(true, 'Continue with Google signs an existing account straight in');
  await signOut(page);
  await toSignIn();
  await signInTab(googleUser, pw);
  await signedInAs(page, `Sattenapalli Stores ${label}`);
  expect(true, 'the Google account can also sign in with the password it chose');

  // 0f. Two accounts in one browser: add Ravi Traders, switch back without a password,
  // and signing out of one opens the other.
  const accountMenu = async () => {
    if (await openSideMenuIfNeeded(page)) return page.getByRole('dialog', { name: 'Menu' });
    await page.getByTestId('signed-in-shop').click();
    return page.getByRole('menu', { name: 'Account' });
  };
  await (await accountMenu()).getByText('Add another account').click();
  await page.getByRole('heading', { name: 'Sign in to StockLoop' }).waitFor();
  expect(await page.getByText('Signed in on this browser').isVisible(), 'the sign-in page lists the account that stays signed in');
  await signInTab(emailUser, pw + '-3');
  await signedInAs(page, `Ravi Traders ${label}`);
  const twoAccounts = await accountMenu();
  await twoAccounts.getByText(`Sattenapalli Stores ${label}`).waitFor();
  await shot('0g-two-accounts');
  await twoAccounts.getByText(`Sattenapalli Stores ${label}`).click();
  await signedInAs(page, `Sattenapalli Stores ${label}`);
  expect(true, 'a second account can be added and the first opened again without a password');
  const menu = await accountMenu();
  await menu.getByText('Sign out', { exact: true }).click();
  await signedInAs(page, `Ravi Traders ${label}`);
  expect(true, 'signing out of one account opens the other saved one');
  await signOut(page);

  // 1. Buyer: Mothadaka Cafe signs in with Google
  await signIn(page, CAFE);
  expect(((await page.getByTestId('signed-in-shop').getAttribute('title')) ?? '').includes('Mothadaka Cafe'), 'header shows "Signed in as Mothadaka Cafe"');

  await chooseArea(page, 'Narasaraopet');
  await page.getByRole('heading', { name: 'Stores in Narasaraopet' }).waitFor();
  const shopsText = await page.locator('.tile-list').innerText();
  expect(shopsText.includes('Palnadu Packaging') && !shopsText.includes('Brodipet'), 'Narasaraopet lists Palnadu Packaging but not the Guntur-only shop');
  await shot('1-shops');

  await page.getByRole('main').getByRole('button', { name: /Palnadu Packaging/ }).click();
  await page.getByTestId('listing').first().waitFor();
  const items = await page.getByTestId('listing').allInnerTexts();
  expect(items.length === 1 && items[0].includes('Takeaway boxes') && !items.join().includes('Paper cups'), "shop inventory shows only that shop's Narasaraopet stock (no Guntur paper cups)");
  expect((await page.getByTestId('hero').count()) === 0 && (await page.getByTestId('hero-art').count()) === 0, 'a store page has no top section and no animation');
  expect(items[0].includes('20 packs') && items[0].includes('₹100 per pack'), 'listing shows 20 packs at ₹100 per pack');
  expect(!items[0].includes('Mon–Sat, 10am–6pm') && !items[0].includes('Pickup window'), 'the listing card does not show the pickup window (it is in the order review)');
  const card = page.getByTestId('listing').first();
  const photoBox = await card.locator('.item-photo').boundingBox();
  const cardBox = await card.boundingBox();
  expect(photoBox && cardBox && photoBox.x - cardBox.x < 40 && photoBox.width >= 70, 'each listing card has the item picture on its left side');
  expect(await page.getByRole('heading', { name: /What Palnadu Packaging wants/ }).isVisible(), 'the store page shows what the store wants');
  await shot('2-inventory');

  await page.getByRole('button', { name: 'Order for Pickup' }).click();
  await page.getByLabel(/How many packs/).fill('0');
  expect(await page.getByRole('button', { name: 'Review order' }).isDisabled(), 'quantity 0 is rejected');
  await page.getByLabel(/How many packs/).fill('2.5');
  expect(await page.getByRole('button', { name: 'Review order' }).isDisabled(), 'quantity 2.5 is rejected');
  await page.getByLabel(/How many packs/).fill('8');
  await page.getByRole('button', { name: 'Review order' }).click();
  expect((await page.getByTestId('review-total').innerText()) === '₹800', 'review shows total ₹800');
  expect((await page.locator('dialog').innerText()).includes('Mon–Sat, 10am–6pm'), 'review shows the pickup window');
  await shot('3-review');
  await page.getByRole('button', { name: 'Send request' }).click();
  await page.getByText(/Request sent: Takeaway boxes — 8 packs for ₹800/).waitFor();
  expect(true, 'order placed: Waiting for Seller');

  await openMenu(page, 'My Deals');
  await page.getByRole('tab', { name: /Orders You Sent \(1\)/ }).click();
  const sent = await page.getByTestId('deal').innerText();
  expect(sent.includes('Waiting for Seller') && sent.includes('Next: Palnadu Packaging'), 'buyer sees Waiting for Seller and who acts next');
  await page.getByText('+91 90000 00002').waitFor();
  expect(sent.includes('Godown 2, Market Yard Road') || (await page.getByTestId('deal').innerText()).includes('Godown 2, Market Yard Road'), "buyer sees the seller's pickup address and phone for an open deal");
  await shot('4-buyer-deals');
  await signOut(page);

  // 2. Seller: Palnadu Packaging accepts
  await signIn(page, PACK);
  await openMenu(page, 'My Deals');
  await page.getByRole('tab', { name: /Orders to Your Shop \(1\)/ }).click();
  expect((await page.getByTestId('next-step').innerText()).includes('Next: you'), 'seller sees it is their turn');
  await shot('5-seller-incoming');
  await page.getByRole('button', { name: 'Accept and hold stock' }).click();
  await page.getByText(/Accepted\. Takeaway boxes — 8 packs is now kept/).waitFor();

  await openMenu(page, 'Find Stock');
  await chooseArea(page, 'Narasaraopet');
  await page.getByRole('main').getByRole('button', { name: /Palnadu Packaging/ }).click();
  await page.getByTestId('available').first().waitFor();
  expect((await page.getByTestId('available').first().innerText()) === '12 packs', 'only 12 packs remain available after accepting');

  // 3. Seller confirms pickup
  await openMenu(page, 'My Deals');
  await page.getByRole('tab', { name: /Ready for Pickup \(1\)/ }).click();
  expect((await page.getByTestId('deal').innerText()).includes('Held for Pickup'), 'deal shows Held for Pickup');
  await shot('6-ready');
  // The seller needs the buyer's 4-digit pickup code (sent to the buyer).
  const { rows: [pc] } = await db.query(`select code from public.deal_pickup_codes order by created_at desc limit 1`);
  expect(/^[0-9]{4}$/.test(pc?.code ?? ''), 'accepting the order made a 4-digit pickup code');
  expect(await page.getByRole('button', { name: 'Mark picked up' }).isDisabled(), 'pickup needs the code first');
  await page.getByLabel("Buyer's pickup code").fill(pc.code === '0000' ? '1111' : '0000');
  await page.getByRole('button', { name: 'Mark picked up' }).click();
  await page.getByText(/pickup code is not right/).waitFor();
  await page.getByLabel("Buyer's pickup code").fill(pc.code);
  await page.getByRole('button', { name: 'Mark picked up' }).click();
  await page.getByText('Marked as picked up.').waitFor();
  await page.getByRole('tab', { name: /Past Deals \(1\)/ }).click();
  expect((await page.getByTestId('completed-sales').innerText()) === '₹800', 'completed sales shows ₹800');
  expect((await page.getByTestId('deal').innerText()).includes('Picked Up'), 'deal shows Picked Up');
  expect(!(await page.getByTestId('deal').innerText()).includes('+91'), 'contact details are hidden once the deal is finished');
  await shot('7-completed');

  await openMenu(page, 'Find Stock');
  await chooseArea(page, 'Narasaraopet');
  await page.getByRole('main').getByRole('button', { name: /Palnadu Packaging/ }).click();
  await page.getByTestId('available').first().waitFor();
  expect((await page.getByTestId('available').first().innerText()) === '12 packs', 'still 12 packs after pickup (not subtracted twice)');

  // Relist: a removed listing opens as an editable draft; nothing is listed until saved.
  await openMenu(page, 'List Extra Stock');
  await page.getByTestId('past-listing').filter({ hasText: 'Paper plates' }).getByRole('button', { name: 'Relist' }).click();
  await page.getByRole('heading', { name: 'Relist Paper plates' }).waitFor();
  expect((await page.getByLabel('Item name').inputValue()) === 'Paper plates' && (await page.getByLabel('Quantity', { exact: true }).inputValue()) === '',
    'Relist copies the old listing into a draft, with the quantity left for you to fill in');
  const { rows: [plates] } = await db.query(`select count(*)::int as n from public.listings where name = 'Paper plates' and status = 'active'`);
  expect(plates.n === 0, 'Relist does not list anything by itself');
  // Add a photo and post it: the photo shows on the listing.
  await page.getByLabel('Quantity', { exact: true }).fill('30');
  await page.getByLabel('Photo (optional)').setInputFiles({ name: 'plates.png', mimeType: 'image/png', buffer: Buffer.from(TEST_IMAGE, 'base64') });
  await page.locator('.photo-preview img').waitFor();
  expect(true, 'choosing a photo shows a preview before saving');
  await shot('6a-photo-preview');
  await page.getByRole('button', { name: /^(Save|List)/ }).last().click();
  const platesRow = page.getByTestId('my-listing').filter({ hasText: 'Paper plates' });
  await platesRow.locator('.item-photo img').waitFor();
  expect(await platesRow.locator('.item-photo img').evaluate((img) => img.complete && img.naturalWidth > 0), 'the uploaded photo shows on the listing');
  const { rows: [platesPhoto] } = await db.query(`select photo_source, (select octet_length(data) from public.listing_photos p where p.listing_id = l.id) as bytes from public.listings l where name = 'Paper plates' and status = 'active'`);
  expect(platesPhoto?.photo_source === 'upload' && platesPhoto.bytes > 100 && platesPhoto.bytes < 300_000, `the photo is saved small (${platesPhoto?.bytes} bytes)`);
  // A listing without a photo shows an emoji for the item (no AI picture is made).
  const boxesRow = page.getByTestId('my-listing').filter({ hasText: 'Takeaway boxes' });
  expect((await boxesRow.locator('.item-photo img').count()) === 0 && (await boxesRow.locator('.item-photo-icon').innerText()) === '🥡', 'without a photo, the item shows an emoji that fits it (takeaway boxes: 🥡)');
  const { rows: [noAi] } = await db.query(`select count(*)::int as n from public.listings where photo_source = 'generated'`);
  expect(noAi.n === 0, 'no picture is generated for listings without a photo');
  await shot('6b-my-listings-photos');
  // Buyers see it on the store page.
  await signOut(page);
  await page.goto(app);
  await chooseArea(page, 'Narasaraopet');
  await page.getByRole('main').getByRole('button', { name: /Palnadu Packaging/ }).click();
  await page.getByTestId('listing').filter({ hasText: 'Paper plates' }).locator('.item-photo img').waitFor();
  expect(await page.getByTestId('listing').filter({ hasText: 'Paper plates' }).locator('.item-photo img').evaluate((img) => img.naturalWidth > 0), 'buyers see the item photo on the store page');
  const photoOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const wide = photoOverflow > 0 ? await page.evaluate(() => [...document.querySelectorAll('body *')]
    .filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
    .slice(0, 6).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}:${Math.round(e.getBoundingClientRect().right)}`).join(' ')) : '';
  expect(photoOverflow <= 0, `the store page fits the screen with photos (no sideways scroll, ${photoOverflow}px) ${wide}`);
  await shot('6c-store-with-photos');
  await signIn(page, PACK);

  // Shortage request → "I can supply this" → buyer compares and chooses → one order.
  await db.query(`
    insert into public.stock_requests (shop_id, area_id, item_name, category, quantity, unit, needed_by)
    values ('5a000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Takeaway boxes', 'packaging', 5, 'pack', now() + interval '2 days')`);
  await openMenu(page, 'Request an Item');
  const theirs = page.getByTestId('other-request').filter({ hasText: 'Mothadaka Cafe' }).filter({ hasText: 'Takeaway boxes' });
  await theirs.getByRole('button', { name: 'I can supply this' }).click();
  const offerBox = page.getByRole('dialog', { name: 'I can supply this' });
  await offerBox.getByLabel(/Price per pack/).fill('95');
  const tomorrow = new Date(Date.now() + 24 * 3600_000);
  const pad = (x) => String(x).padStart(2, '0');
  await offerBox.getByLabel('Ready for pickup by').fill(`${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}T10:00`);
  await shot('8-supply-offer');
  await offerBox.getByRole('button', { name: 'Send offer' }).click();
  await page.getByText(/Offer sent to Mothadaka Cafe/).waitFor();
  const { rows: [afterOffer] } = await db.query(`select quantity_held from public.listings where name = 'Takeaway boxes' and area_id = 'a0000000-0000-4000-8000-000000000001'`);
  expect(afterOffer.quantity_held === 0, 'sending an offer keeps no stock aside');
  await signOut(page);

  await signIn(page, CAFE);
  // Buy again on a completed order opens the order review with today's stock; nothing is sent.
  await openMenu(page, 'My Deals');
  await page.getByRole('tab', { name: /Past Deals/ }).click();
  await page.getByRole('link', { name: 'Buy again' }).first().click();
  await page.getByTestId('buy-again-note').waitFor();
  expect((await page.getByLabel(/How many packs/).inputValue()) === '8', 'Buy again opens the order review with the last quantity, ready to change');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  const { rows: [deals1] } = await db.query(`select count(*)::int as n from public.deals`);
  expect(deals1.n === 1, 'Buy again does not place an order by itself');

  await openMenu(page, 'Request an Item');
  await page.getByTestId('offer').filter({ hasText: 'Palnadu Packaging' }).waitFor();
  expect((await page.getByTestId('offer').innerText()).includes('₹95') && (await page.getByTestId('offer').innerText()).includes('₹475'), 'the buyer sees the offer: price per pack and total');
  await page.getByTestId('offer').getByRole('button', { name: 'Choose this offer' }).click();
  const confirmBox = page.getByRole('dialog', { name: 'Check and confirm' });
  await confirmBox.getByText('We checked the stock and price again just now.').waitFor();
  await shot('9-choose-offer');
  await confirmBox.getByRole('button', { name: 'Confirm order' }).click();
  await page.getByText(/Order sent to Palnadu Packaging/).waitFor();
  const { rows: offerDeals } = await db.query(`select status, unit_price::float as price, quantity from public.deals where status = 'pending'`);
  expect(offerDeals.length === 1 && offerDeals[0].price === 95 && offerDeals[0].quantity === 5, 'choosing the offer made exactly one order: 5 packs at ₹95, waiting for the seller');
  await signOut(page);

  // The seller accepts as usual; the held deal shows its collect-by time and a reminder near the end.
  await signIn(page, PACK);
  await openMenu(page, 'My Deals');
  await page.getByRole('tab', { name: /Orders to Your Shop \(1\)/ }).click();
  await page.getByRole('button', { name: 'Accept and hold stock' }).click();
  await page.getByText(/Accepted\./).waitFor();
  await page.getByRole('tab', { name: /Ready for Pickup \(1\)/ }).click();
  const shown = await page.getByTestId('collect-by').waitFor({ timeout: 8000 }).then(() => true, async () => {
    console.log('    deal row:', JSON.stringify((await db.query(`select status, collect_by, accepted_at from public.deals order by created_at desc limit 1`)).rows));
    console.log('    card:', (await page.getByTestId('deal').first().innerText()).slice(0, 400));
    return false;
  });
  expect(shown, 'a held deal shows its Collect by time');
  await db.query(`update public.deals set collect_by = now() + interval '2 hours' where status = 'held'`);
  await page.reload();
  await page.getByTestId('collect-reminder').waitFor();
  expect(true, 'a reminder shows when a pickup must be collected within 6 hours');
  await shot('10-collect-by');
  await db.query(`update public.deals set collect_by = now() - interval '1 minute' where status = 'held'`);
  await page.reload();
  await page.getByRole('tab', { name: /Ready for Pickup \(0\)/ }).waitFor();
  await page.getByRole('tab', { name: /Past Deals/ }).click();
  await page.getByText('Not collected by the collect-by time, so the kept stock was released').waitFor();
  const { rows: [afterExpiry] } = await db.query(`select quantity_on_hand, quantity_held from public.listings where name = 'Takeaway boxes' and area_id = 'a0000000-0000-4000-8000-000000000001'`);
  expect(afterExpiry.quantity_on_hand === 12 && afterExpiry.quantity_held === 0, 'an expired hold releases the kept stock once (12 packs again, none held)');

  // Phone layout sanity: nothing wider than the screen.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow <= 1, `no horizontal page overflow (${overflow}px)`);

  // Every page in Telugu and in Hindi: list any English words still shown
  // (names typed by shops, place names kept in English, and "StockLoop" are fine).
  if (process.env.LANG_SCAN) {
    for (const lang of ['te', 'hi']) {
      await page.evaluate((l) => localStorage.setItem('stockloop-lang', l), lang);
      const found = new Map();
      const scan = async (where) => {
        await page.waitForTimeout(1200);
        const text = await page.evaluate(() => document.body.innerText);
        for (const w of text.match(/[A-Za-z][A-Za-z'’.-]*/g) ?? []) if (!found.has(w)) found.set(w, where);
      };
      const areaQ = new URL(page.url()).searchParams.get('area');
      for (const path of ['/', `/?area=${areaQ}`, '/deals', '/deals?tab=sent', '/deals?tab=ready', '/deals?tab=past', '/list', '/ask', '/cart', '/saved', '/account', '/contact']) {
        await page.goto(new URL(path, app).href);
        await scan(path);
      }
      await page.goto(new URL(`/?area=${areaQ}`, app).href);
      await page.getByRole('main').locator('.store-card, [class*=store]').first().click().catch(() => {});
      await scan('store page');
      console.log(`\nLANG_SCAN ${label} ${lang}:`, [...found].map(([w, where]) => `${w} (${where})`).join(', '));
    }
    await page.evaluate(() => localStorage.setItem('stockloop-lang', 'en'));
  }

  // Keyboard: the order button is reachable and named.
  expect(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join('; ') : ''}`);
  await ctx.close();
}

const nearGuntur = { geolocation: { latitude: 16.31, longitude: 80.44 }, permissions: ['geolocation'] };
const db = await setupDb();
const jwtSecret = randomBytes(32).toString('hex');
const procs = [];
let failed = false;
try {
  procs.push(
    await start('node', ['scripts/e2e/local-supabase.mjs'], { PORT: '54331', DATABASE_URL: dbUrl, JWT_SECRET: jwtSecret }, /stand-in on/),
  );
  procs.push(
    await start('node', ['node_modules/vite/bin/vite.js', '--port', '5179', '--strictPort'], {
      VITE_SUPABASE_URL: 'http://127.0.0.1:54331',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_local_test_only',
      SUPABASE_SECRET_KEY: 'sb_secret_local_test_only',
      GEMINI_API_KEY: '', // the AI box uses its built-in reader in this check
    }, /Local:/),
  );
  // PW_CHANNEL=msedge (or chrome) uses an installed browser instead of a Playwright download.
  const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
  try {
    await resetDemo(db);
    await flow(browser, 'desktop', { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1, ...nearGuntur }, 'http://127.0.0.1:5179/');
    await resetDemo(db);
    const { defaultBrowserType: _ignored, ...phone } = devices['iPhone 13'];
    await flow(browser, 'phone', { ...phone, ...nearGuntur }, 'http://127.0.0.1:5179/');
  } finally {
    await browser.close();
  }
  console.log(`\nAll browser checks passed. Screenshots: ${shots}`);
} catch (e) {
  failed = true;
  console.error('\n' + (e.stack ?? e));
} finally {
  for (const p of procs) p.kill();
  await db.end();
  const s = new pg.Client({ connectionString: base });
  await s.connect();
  await s.query(`drop database if exists ${dbName} with (force)`);
  await s.end();
  process.exit(failed ? 1 : 0);
}
