import { t } from '../lib/i18n';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  expireOverdueHolds,
  getAreas,
  getCategories,
  getMyListings,
  getShop,
  getShopInventory,
  getShopWants,
  getStoresInArea,
  offerSwap,
  placeOrder,
  type StoreSummary,
} from '../lib/api';
import { conditionLabels, formatDateTime, formatRupees, friendlyError, itemQty, plural, quantityError, unitPlural } from '../lib/format';
import { detectPosition, distanceKm, nearestArea, rememberArea, rememberedArea } from '../lib/location';
import { lookFor, storeLook } from '../lib/look';
import { useSession } from '../lib/session';
import type { Area, Category, Listing, Shop } from '../lib/types';
import { useAsync } from '../lib/useAsync';
import { Empty, ErrorNote, Field, Loading, Modal, SuccessNote } from '../components/ui';
import { ArrowRightIcon, CartIcon, ChevronDownIcon, ChevronLeftIcon, CrosshairIcon, HeartIcon, PinIcon, SearchIcon } from '../components/Icons';
import { useBasket } from '../lib/basket';
import { CHOOSE_AREA_EVENT, StockAssistant } from '../components/StockAssistant';
import { ItemPhoto } from '../components/ItemPhoto';
import { HeroArt } from '../components/HeroArt';

type Here = { lat: number; lng: number };
type Locating =
  | { state: 'idle' }
  | { state: 'busy' }
  | { state: 'found'; area: Area; km: number }
  | { state: 'failed'; reason: string };

/**
 * Home, laid out like a shopping app: your area at the top (found from your
 * location, or chosen in "Choose your area"), then search and stores, then a
 * store's stock and what it wants. The location never leaves the browser.
 */
export default function FindStock() {
  const [params, setParams] = useSearchParams();
  const areaId = params.get('area') ?? '';
  const shopId = params.get('shop') ?? '';
  const areas = useAsync(getAreas, []);
  const categories = useAsync(getCategories, []);
  const [locating, setLocating] = useState<Locating>({ state: 'idle' });
  const [here, setHere] = useState<Here | null>(null);
  const [picking, setPicking] = useState(false);
  // The floating Ask AI button can ask for the area chooser from any page.
  useEffect(() => {
    const choose = () => setPicking(true);
    window.addEventListener(CHOOSE_AREA_EVENT, choose);
    return () => window.removeEventListener(CHOOSE_AREA_EVENT, choose);
  }, []);
  const { loading, session } = useSession();
  const area = areas.data?.find((a) => a.id === areaId);

  const setArea = (id: string) => {
    rememberArea(id);
    setParams({ area: id });
  };
  // "s" is what you typed in the area search; it is kept while you look at a store.
  const typed = params.get('s') ?? '';
  // "c" is the category chosen in the area; it is kept too, so Back returns to it.
  const cat = params.get('c') ?? '';
  const listParams = (over: Record<string, string> = {}) => ({
    area: areaId,
    ...(typed ? { s: typed } : {}),
    ...(cat ? { c: cat } : {}),
    ...over,
  });
  const openShop = (id: string, q?: string, inArea?: string) =>
    inArea && inArea !== areaId
      ? (rememberArea(inArea), setParams({ area: inArea, shop: id, ...(q ? { q } : {}) }))
      : setParams(listParams({ shop: id, ...(q ? { q } : {}) }));

  async function locate(list: Area[], fallback: boolean) {
    setLocating({ state: 'busy' });
    try {
      const pos = await detectPosition();
      const near = nearestArea(list, pos);
      if (!near) throw new Error(t('No areas have a map position yet.'));
      setHere(pos);
      setLocating({ state: 'found', area: near.area, km: near.km });
      setArea(near.area.id);
      setPicking(false);
    } catch (e) {
      setLocating({ state: 'failed', reason: e instanceof Error ? e.message : t('Your location is not available right now.') });
      const last = rememberedArea();
      if (fallback && last && list.some((a) => a.id === last)) setParams({ area: last });
    }
  }

  // No area in the address: open the area chosen last time. The browser is asked for
  // the location only when "Use my current location" is pressed, never by itself.
  useEffect(() => {
    if (!areas.data || areaId) return;
    const last = rememberedArea();
    if (last && areas.data.some((a) => a.id === last)) setParams({ area: last }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areas.data]);

  const status =
    locating.state === 'busy'
      ? t('Finding your location…')
      : locating.state === 'found' && locating.area.id === areaId
        ? t('You’re near {area}', { area: locating.area.name }) + (locating.km >= 1 ? ' · ' + t('about {n} km away', { n: Math.round(locating.km) }) : '')
        : area
          ? t('Chosen by you')
          : '';

  return (
    <section className="home" aria-labelledby="find-title">
      <div className="home-top">
        <div className="location-bar">
          <button type="button" className="location-btn" onClick={() => setPicking(true)} aria-haspopup="dialog">
            <PinIcon className="location-pin" />
            <span className="location-text">
              <span className="location-label">{t('Your area')}</span>
              <strong>{area?.name ?? (areas.loading ? t('Loading…') : t('Choose area'))}</strong>
            </span>
            <ChevronDownIcon size={18} />
          </button>
          <p className="location-status" role="status" data-testid="location-status">
            {status}
          </p>
        </div>
      </div>
      <ErrorNote>{areas.error}</ErrorNote>

      {shopId ? (
        <h1 id="find-title" className="sr-only">{area ? t('Find Stock in {area}', { area: area.name }) : t('Find Stock from shops near you')}</h1>
      ) : (
        <Hero
          title={area ? t('Find Stock in {area}', { area: area.name }) : t('Find Stock from shops near you')}
          cue={areaId ? t('See stores') : null}
        />
      )}
      <div id="below-hero" />

      {!areaId && !areas.loading && (
        <Welcome
          busy={locating.state === 'busy'}
          failed={locating.state === 'failed' ? locating.reason : null}
          onLocate={() => areas.data && void locate(areas.data, false)}
          onChoose={() => setPicking(true)}
          areas={areas.data ?? []}
          onOpen={openShop}
        />
      )}
      {areaId && !shopId && (
        <AreaHome
          key={areaId}
          areaId={areaId}
          areaName={area?.name ?? ''}
          initialQuery={typed}
          onSearch={(text) => {
            const { s: _old, ...rest } = listParams();
            setParams(text ? { ...rest, s: text } : rest, { replace: true });
          }}
          category={cat}
          onCategory={(c) => {
            const { c: _old, ...rest } = listParams();
            setParams(c ? { ...rest, c } : rest, { replace: true });
          }}
          categories={categories.data ?? []}
          onOpen={openShop}
          onOtherArea={() => setPicking(true)}
          areas={areas.data ?? []}
        />
      )}
      {areaId && shopId && (
        <Inventory
          key={shopId}
          areaId={areaId}
          areaName={area?.name ?? ''}
          shopId={shopId}
          initialSearch={params.get('q') ?? ''}
          buyAgain={params.get('buy') ? { listingId: params.get('buy')!, qty: Number(params.get('n')) || 1 } : null}
          onBuyAgainOpened={() => {
            const next = new URLSearchParams(params);
            next.delete('buy');
            next.delete('n');
            setParams(next, { replace: true });
          }}
          categories={categories.data ?? []}
          // Back to the store list keeps what you searched for ("rice" stays in the box).
          onBack={() => setParams(listParams())}
        />
      )}

      {!loading && !session && (
        <aside className="join-banner" aria-label={t('For shop owners')}>
          <div>
            <strong>{t('Got stock sitting on your shelves?')}</strong>
            <span>{t('Turn it into cash. List it in a few minutes and nearby shops pay you when they collect.')}</span>
          </div>
          <div className="join-actions">
            <Link className="btn btn-primary" to="/signup">
              {t('Get started')}</Link>
            <Link className="btn btn-ghost" to="/signin">
              {t('Sign in')}</Link>
          </div>
        </aside>
      )}

      {picking && areas.data && (
        <Modal title={t('Choose your area')} onClose={() => setPicking(false)}>
          <AreaPicker
            areas={areas.data}
            currentId={areaId}
            here={here}
            busy={locating.state === 'busy'}
            failed={locating.state === 'failed' ? locating.reason : null}
            onLocate={() => void locate(areas.data!, false)}
            onPick={(id) => {
              setLocating({ state: 'idle' });
              setArea(id);
              setPicking(false);
            }}
          />
        </Modal>
      )}
    </section>
  );
}

function Welcome({ busy, failed, onLocate, onChoose, areas, onOpen }: {
  busy: boolean;
  failed: string | null;
  onLocate: () => void;
  onChoose: () => void;
  areas: Area[];
  onOpen: (shopId: string, q?: string, inArea?: string) => void;
}) {
  return (
    <div className="welcome rise">
      <div className="welcome-actions">
        <button type="button" className="btn btn-primary btn-lg" onClick={onLocate} disabled={busy}>
          <CrosshairIcon size={18} />
          {busy ? t('Finding your location…') : t('Use my current location')}
        </button>
        <button type="button" className="btn btn-ghost btn-lg" onClick={onChoose}>
          <SearchIcon size={18} />
          {t('Search for your area')}</button>
        <StockAssistant areaId={null} areaName="" areas={areas} onOpen={onOpen} onOtherArea={onChoose} />
      </div>
      {failed && <p className="welcome-note">{failed}{' '}{t('Search for your area instead.')}</p>}
      <ol className="how">
        <li>
          <span className="how-num">1</span>
          <strong>{t('Choose your area')}</strong>
          <span>{t('We cover Guntur, Narasaraopet and Mothadaka.')}</span>
        </li>
        <li>
          <span className="how-num">2</span>
          <strong>{t('Browse a shop')}</strong>
          <span>{t('See what it has, the prices, when to collect and what it is looking for.')}</span>
        </li>
        <li>
          <span className="how-num">3</span>
          <strong>{t('Reserve or swap')}</strong>
          <span>{t('The seller keeps it aside for you. Pay when you collect.')}</span>
        </li>
      </ol>
    </div>
  );
}

/** The top of the home page: StockLoop, two lines about it, and the 3D picture. */
function Hero({ title, cue }: { title: string; cue: string | null }) {
  return (
    <div className="hero" data-testid="hero">
      <HeroArt />
      <div className="hero-text">
        <p className="hero-brand">StockLoop</p>
        <h1 id="find-title" className="hero-title">{title}</h1>
        <p className="hero-lead">
          {t('Kirana stores, bakeries, cafes and suppliers near you list what they have spare. Reserve it in a minute, collect it the same day and pay the seller in person.')}
        </p>
        {cue && (
          <button
            type="button"
            className="btn btn-primary hero-cue"
            onClick={() => document.getElementById('below-hero')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}
          >
            {cue}
            <ChevronDownIcon size={18} />
          </button>
        )}
      </div>
    </div>
  );
}

/** "Choose your area": search box, current location, and the list of areas. */
function AreaPicker({
  areas,
  currentId,
  here,
  busy,
  failed,
  onLocate,
  onPick,
}: {
  areas: Area[];
  currentId: string;
  here: Here | null;
  busy: boolean;
  failed: string | null;
  onLocate: () => void;
  onPick: (id: string) => void;
}) {
  const [q, setQ] = useState('');
  const shown = areas
    .filter((a) => [a.name, a.name_en ?? ''].some((n) => n.toLowerCase().includes(q.trim().toLowerCase())))
    .map((a) => ({
      a,
      km: here && a.latitude != null && a.longitude != null ? distanceKm(here, { lat: a.latitude, lng: a.longitude }) : null,
    }))
    .sort((x, y) => (x.km ?? 0) - (y.km ?? 0) || x.a.name.localeCompare(y.a.name));
  return (
    <div className="picker">
      <label className="search-box">
        <SearchIcon size={18} />
        <span className="sr-only">{t('Search for your area')}</span>
        <input data-autofocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search for your area')} />
      </label>
      <button type="button" className="picker-locate" onClick={onLocate} disabled={busy}>
        <CrosshairIcon size={18} />
        <span>
          <strong>{busy ? t('Finding your location…') : t('Use my current location')}</strong>
          <span className="muted small">{failed ?? t('Picks the nearest area for you')}</span>
        </span>
      </button>
      <ul className="picker-list" aria-label={t('Areas')}>
        {shown.map(({ a, km }) => (
          <li key={a.id}>
            <button type="button" className={`picker-item${a.id === currentId ? ' on' : ''}`} aria-current={a.id === currentId || undefined} onClick={() => onPick(a.id)}>
              <PinIcon size={18} />
              <span className="picker-name">{a.name}</span>
              {km !== null && <span className="muted small">{km < 1 ? t('Here') : `${Math.round(km)} km`}</span>}
            </button>
          </li>
        ))}
        {!shown.length && <li className="muted picker-empty">{t('No area called “')}{q}{t('” yet.')}</li>}
      </ul>
    </div>
  );
}

/** An area: search across its stores, filter by category, and the store list. */
function AreaHome({
  areaId,
  areaName,
  initialQuery,
  categories,
  onOpen,
  onOtherArea,
  areas,
  onSearch,
  category,
  onCategory,
}: {
  areaId: string;
  areaName: string;
  initialQuery: string;
  onSearch: (text: string) => void;
  category: string;
  onCategory: (slug: string) => void;
  categories: Category[];
  onOpen: (shopId: string, q?: string, inArea?: string) => void;
  onOtherArea: () => void;
  areas: Area[];
}) {
  const { session } = useSession();
  const stores = useAsync(() => getStoresInArea(areaId, Boolean(session)), [areaId, Boolean(session)]);
  const [q, setQ] = useState(initialQuery);
  const cat = category;
  const setCat = onCategory;
  const list = stores.data ?? [];
  const used = categories.filter((c) => list.some((s) => s.items.some((i) => i.category === c.slug)));
  const query = q.trim().toLowerCase();
  const filtering = Boolean(query || cat);
  const matches = useMemo(
    () =>
      list
        .flatMap((s) => s.items.map((i) => ({ i, s })))
        .filter(({ i }) => (!cat || i.category === cat) && (!query || i.name.toLowerCase().includes(query)))
        .sort((x, y) => x.i.name.localeCompare(y.i.name) || x.i.price_per_unit - y.i.price_per_unit),
    [list, query, cat],
  );

  return (
    <div>
      <div className="area-tools">
        <label className="search-box search-main">
          <SearchIcon size={20} />
          <span className="sr-only">{t('Search items in')}{' '}{areaName}</span>
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              onSearch(e.target.value.trim());
            }}
            placeholder={t('Search rice, oil, soap…')}
          />
        </label>
        <StockAssistant areaId={areaId} areaName={areaName} areas={areas} onOpen={onOpen} onOtherArea={onOtherArea} />
      </div>
      {used.length > 0 && (
        <div className="cat-row" role="group" aria-label={t('Categories')}>
          <button type="button" className={`cat${!cat ? ' on' : ''}`} aria-pressed={!cat} onClick={() => setCat('')}>
            {t('All')}</button>
          {used.map((c) => (
            <button key={c.slug} type="button" className={`cat${cat === c.slug ? ' on' : ''}`} aria-pressed={cat === c.slug} onClick={() => setCat(cat === c.slug ? '' : c.slug)}>
              <span className="cat-dot" style={{ background: lookFor(c.slug).tint }} aria-hidden="true" />
              {c.label}
            </button>
          ))}
        </div>
      )}

      {stores.loading ? (
        <SkeletonGrid />
      ) : stores.error ? (
        <ErrorNote>{stores.error}</ErrorNote>
      ) : filtering ? (
        <ItemResults matches={matches} query={q.trim()} areaName={areaName} onOpen={onOpen} onOtherArea={onOtherArea} />
      ) : (
        <StoreGrid stores={list} areaName={areaName} onOpen={onOpen} />
      )}
    </div>
  );
}

function ItemResults({
  matches,
  query,
  areaName,
  onOpen,
  onOtherArea,
}: {
  matches: { i: StoreSummary['items'][number]; s: StoreSummary }[];
  query: string;
  areaName: string;
  onOpen: (shopId: string, q?: string) => void;
  onOtherArea: () => void;
}) {
  return (
    <div>
      <div className="section-head">
        <h2>{query ? t('Results for “{q}”', { q: query }) : t('Items')}</h2>
        <span className="muted">{plural(matches.length, 'item')}</span>
      </div>
      {!matches.length ? (
        <Empty title={t('Nothing like that in {area} right now.', { area: areaName })}>
          <p>{t('Post a request so nearby sellers can offer it, or look in another area.')}</p>
          <div className="actions empty-actions">
            <Link className="btn btn-primary" to={query ? `/ask?item=${encodeURIComponent(query)}` : '/ask'}>
              {t('Request this item')}</Link>
            <button type="button" className="btn btn-secondary" onClick={onOtherArea}>
              {t('Try another area')}</button>
          </div>
        </Empty>
      ) : (
        <ul className="result-list">
          {matches.map(({ i, s }, n) => (
            <li key={`${s.shop.id}-${i.name}-${n}`} className="rise" style={{ ['--d' as string]: Math.min(n, 8) }}>
              <button type="button" className="result spot" onClick={() => onOpen(s.shop.id, i.name)}>
                <ItemPhoto listing={i} size="sm" />
                <span className="result-main">
                  <strong>{i.name}</strong>
                  <span className="muted small">{s.shop.name}</span>
                </span>
                <span className="result-price">
                  {formatRupees(i.price_per_unit)}
                  <span className="muted small"> / {i.unit}</span>
                </span>
                <ArrowRightIcon size={18} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StoreGrid({ stores, areaName, onOpen }: { stores: StoreSummary[]; areaName: string; onOpen: (id: string) => void }) {
  if (!stores.length)
    return (
      <Empty title={t('No stores in {area} yet.', { area: areaName })}>
        <p>
          {t('Try another area, or')}{' '}<Link to="/signup">{t('add your store')}</Link>{' '}{t('and be the first here.')}</p>
      </Empty>
    );
  return (
    <div>
      <div className="section-head">
        <h2>{t('Stores in')}{' '}{areaName}</h2>
        <span className="muted">{plural(stores.length, 'store')}</span>
      </div>
      <ul className="tile-list store-grid">
        {stores.map(({ shop, itemCount, preview, wantCount }, i) => {
          const look = storeLook(shop.business_type);
          return (
            <li key={shop.id} className="rise" style={{ ['--d' as string]: Math.min(i, 8) }}>
              <button type="button" className="store-card spot" onClick={() => onOpen(shop.id)}>
                <span className="store-head">
                  <span className="store-avatar" style={{ background: look.from }} aria-hidden="true">
                    {shop.name.trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="store-title">
                    <span className="tile-title">{shop.name}</span>
                    <span className="store-meta">{t(look.label)}</span>
                  </span>
                </span>
                <span className="store-preview">{preview.length ? preview.join(' · ') : t('No stock listed yet')}</span>
                <span className="store-stats">
                  <span className="stat stat-stock">{plural(itemCount, 'item')}{' '}{t('in stock')}</span>
                  {wantCount !== null && wantCount > 0 && <span className="stat stat-want">{t('Needs')}{' '}{plural(wantCount, 'item')}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SkeletonGrid() {
  return (
    <ul className="tile-list store-grid" aria-label={t('Loading')}>
      {[0, 1, 2].map((i) => (
        <li key={i} className="skeleton" />
      ))}
    </ul>
  );
}

function Inventory({
  areaId,
  areaName,
  shopId,
  initialSearch,
  buyAgain,
  onBuyAgainOpened,
  categories,
  onBack,
}: {
  areaId: string;
  areaName: string;
  shopId: string;
  initialSearch: string;
  /** "Buy again" from My Deals: open the order review for this item, with today's price and stock. */
  buyAgain: { listingId: string; qty: number } | null;
  onBuyAgainOpened: () => void;
  categories: Category[];
  onBack: () => void;
}) {
  const { session, shop: myShop } = useSession();
  const basket = useBasket();
  // Signed-in shops first release holds whose collect-by time passed, so stock is current.
  const items = useAsync(async () => {
    if (session) await expireOverdueHolds();
    return getShopInventory(shopId, areaId);
  }, [shopId, areaId]);
  const shopName = useAsync(() => getShop(shopId), [shopId]);
  const wants = useAsync(() => (session ? getShopWants(shopId) : Promise.resolve(null)), [shopId, Boolean(session)]);
  const [search, setSearch] = useState(initialSearch);
  const [category, setCategory] = useState('');
  const [ordering, setOrdering] = useState<Listing | null>(null);
  const [repeatQty, setRepeatQty] = useState<number | null>(null);
  const [repeatMissing, setRepeatMissing] = useState(false);
  // Buy again: once the store's stock is loaded, open the order review (never send it).
  useEffect(() => {
    if (!buyAgain || !items.data) return;
    const l = items.data.find((x) => x.id === buyAgain.listingId && x.quantity_available > 0);
    if (l && session && myShop?.id !== l.shop_id) {
      setRepeatQty(Math.min(Math.max(1, buyAgain.qty), l.quantity_available));
      setOrdering(l);
    } else {
      setRepeatMissing(true);
    }
    onBuyAgainOpened();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buyAgain?.listingId, items.data]);
  const [swapping, setSwapping] = useState<Listing | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (items.data ?? []).filter(
      (l) => (!category || l.category === category) && (!q || l.name.toLowerCase().includes(q) || (l.notes ?? '').toLowerCase().includes(q)),
    );
  }, [items.data, search, category]);

  const seller: Shop | null = shopName.data ?? null;
  const catLabel = (slug: string) => categories.find((c) => c.slug === slug)?.label ?? slug;
  const isOwnShop = myShop?.id === shopId;
  const look = storeLook(seller?.business_type);
  const usedCategories = categories.filter((c) => (items.data ?? []).some((l) => l.category === c.slug));

  return (
    <div>
      <button type="button" className="back-link" onClick={onBack}>
        <ChevronLeftIcon size={18} />
        {t('All stores in')}{' '}{areaName}
      </button>
      <div className="store-banner rise">
        <span className="store-avatar lg" style={{ background: look.from }} aria-hidden="true">
          {(seller?.name ?? ' ').trim().charAt(0).toUpperCase()}
        </span>
        <div>
          <h2>{seller?.name ?? t('Store')}</h2>
          <p className="banner-sub">
            {t(look.label)} · {areaName}
          </p>
        </div>
      </div>
      <SuccessNote>{done}</SuccessNote>
      {isOwnShop && <p className="note">{t('This is your store. Other shops see these items here.')}</p>}

      <section aria-labelledby="wants-title" className="wants">
        <h3 id="wants-title">{t('What')}{' '}{seller?.name ?? t('this store')}{' '}{t('wants')}</h3>
        {!session ? (
          <p className="muted">
            <Link to="/signin">{t('Sign in')}</Link>{' '}{t('to see what this store is looking for.')}</p>
        ) : wants.loading ? (
          <Loading />
        ) : !wants.data?.length ? (
          <p className="muted">{t('Nothing right now.')}</p>
        ) : (
          <ul className="want-list">
            {wants.data.map((w) => (
              <li key={w.id} className="want">
                <span className="cat-dot big" style={{ background: lookFor(w.category).tint }} aria-hidden="true" />
                <span className="want-text">
                  <strong>{w.item_name}</strong>
                  <span className="muted">
                    {' '}
                    · {plural(w.quantity, w.unit)}{' '}{t('· by')}{' '}{formatDateTime(w.needed_by)}
                  </span>
                </span>
                {!isOwnShop && myShop && (
                  <Link className="btn btn-small btn-secondary" to="/list">
                    {t('I have this')}</Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="section-head">
        <h3>{t('In stock')}</h3>
        <span className="muted">{items.data ? plural(items.data.length, 'item') : ''}</span>
      </div>
      <div className="filters" role="search">
        <Field label={t('Search this store')} htmlFor="search">
          <input id="search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('e.g. rice, oil, boxes')} />
        </Field>
        <Field label={t('Category')} htmlFor="category">
          <select id="category" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">{t('All categories')}</option>
            {(usedCategories.length ? usedCategories : categories).map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {items.loading && <SkeletonGrid />}
      <ErrorNote>{items.error}</ErrorNote>
      {!items.loading && !items.error && visible.length === 0 && (
        <Empty title={items.data?.length ? t('No items match your search.') : t('{shop} has no stock listed in {area}.', { shop: seller?.name ?? t('This store'), area: areaName })}>
          {items.data?.length ? (
            <button type="button" className="btn btn-secondary" onClick={() => { setSearch(''); setCategory(''); }}>
              {t('Clear search and filters')}</button>
          ) : null}
        </Empty>
      )}

      <ul className="item-list goods-grid">
        {visible.map((l, i) => (
          <li key={l.id} className="card item good-card rise spot" data-testid="listing" style={{ ['--tint' as string]: lookFor(l.category).tint, ['--d' as string]: Math.min(i, 8) }}>
            {session && !isOwnShop && (
              <button
                type="button"
                className={`icon-btn heart good-heart${basket.isSaved(l.id) ? ' on' : ''}`}
                aria-label={basket.isSaved(l.id) ? t('Remove {item} from saved', { item: l.name }) : `Save ${l.name}`}
                aria-pressed={basket.isSaved(l.id)}
                onClick={() => void basket.toggleSaved(l.id, l.name)}
              >
                <HeartIcon size={20} filled={basket.isSaved(l.id)} />
              </button>
            )}
            <div className="good-top">
              <ItemPhoto listing={l} />
              <div className="item-main">
                <p className="good-cat">
                  <span className="cat-dot" aria-hidden="true" />
                  {catLabel(l.category)} · {t(conditionLabels[l.condition])}
                </p>
                <h3>{l.name}</h3>
                <p className="good-price">
                  {formatRupees(l.price_per_unit)} <span className="muted">{t('per')}{' '}{t(l.unit)}</span>
                </p>
                {/* The pickup window is shown when ordering (in the review), not on the card. */}
                <p className="good-stock">
                  <span className="muted">{t('Available')}:</span>{' '}
                  <strong data-testid="available">{l.quantity_available > 0 ? plural(l.quantity_available, l.unit) : t('Out of stock')}</strong>
                </p>
              </div>
            </div>
            {l.notes && <p className="item-notes">{l.notes}</p>}
            <div className="item-actions">
              {isOwnShop ? (
                <span className="muted">{t('Your listing')}</span>
              ) : l.quantity_available <= 0 ? (
                <span className="muted">{t('Out of stock')}</span>
              ) : !session ? (
                <Link className="btn btn-primary" to="/signin">
                  {t('Sign in to order')}</Link>
              ) : !myShop ? (
                <Link className="btn btn-primary" to="/setup">
                  {t('Create your account to order')}</Link>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary btn-cart"
                    onClick={() => void basket.addToCart(l.id, l.name, 1)}
                    disabled={basket.inCart(l.id) >= l.quantity_available}
                  >
                    <CartIcon size={18} />
                    {basket.inCart(l.id) ? `In cart (${basket.inCart(l.id)}) · Add 1` : t('Add to cart')}
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => setOrdering(l)}>
                    {t('Order for Pickup')}</button>
                  <button type="button" className="btn btn-link" onClick={() => setSwapping(l)}>
                    {t('Offer Swap')}</button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>

      {repeatMissing && (
        <p className="note" role="status" data-testid="buy-again-missing">
          {t('The item from your last order is not in stock here now. Here is what this store has today.')}
        </p>
      )}
      {ordering && (
        <OrderDialog
          listing={ordering}
          initialQty={repeatQty}
          sellerName={seller?.name ?? 'the seller'}
          areaName={areaName}
          onClose={() => {
            setOrdering(null);
            setRepeatQty(null);
          }}
          onPlaced={(msg) => {
            setOrdering(null);
            setRepeatQty(null);
            setDone(msg);
            void items.reload();
          }}
        />
      )}
      {swapping && myShop && (
        <SwapDialog
          listing={swapping}
          myShopId={myShop.id}
          sellerName={seller?.name ?? 'the seller'}
          onClose={() => setSwapping(null)}
          onPlaced={(msg) => {
            setSwapping(null);
            setDone(msg);
          }}
        />
      )}
    </div>
  );
}

function OrderDialog({
  listing,
  initialQty = null,
  sellerName,
  areaName,
  onClose,
  onPlaced,
}: {
  listing: Listing;
  /** Buy again: the quantity from the last order (can be changed). */
  initialQty?: number | null;
  sellerName: string;
  areaName: string;
  onClose: () => void;
  onPlaced: (msg: string) => void;
}) {
  const [qty, setQty] = useState(initialQty ? String(initialQty) : '1');
  const [note, setNote] = useState('');
  const [step, setStep] = useState<'enter' | 'review'>('enter');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const qErr = quantityError(qty, listing.quantity_available, listing.unit);
  const n = qErr ? 0 : Number(qty);
  const total = n * Number(listing.price_per_unit);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await placeOrder(listing.id, n, note);
      onPlaced(
        t('Request sent: {what} for {total}. Wait for {shop} to accept. Track it in My Deals.', { what: itemQty(listing.name, n, listing.unit), total: formatRupees(total), shop: sellerName }),
      );
    } catch (e) {
      setError(friendlyError(e));
      setStep('enter');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={step === 'enter' ? `Order ${listing.name}` : t('Review your order')} onClose={onClose}>
      {step === 'enter' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!qErr) setStep('review');
          }}
          noValidate
        >
          {initialQty && (
            <p className="note" data-testid="buy-again-note">{t('Buy again: check today’s price, stock and pickup time below. Nothing is sent until you confirm.')}</p>
          )}
          <p>
            {plural(listing.quantity_available, listing.unit)}{' '}{t('available at')}{' '}{formatRupees(listing.price_per_unit)}{' '}{t('per')}{' '}{t(listing.unit)}.
          </p>
          <Field label={t('How many {unit}?', { unit: t(unitPlural(listing.unit)) })} htmlFor="order-qty" error={qty !== '' ? qErr : null}>
            <input
              id="order-qty"
              inputMode="numeric"
              type="number"
              min={1}
              max={listing.quantity_available}
              step={1}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              aria-invalid={Boolean(qErr)}
              aria-describedby={qErr ? 'order-qty-error' : undefined}
              autoFocus
            />
          </Field>
          <Field label={t('Note to seller (optional)')} htmlFor="order-note">
            <input id="order-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <p className="total">
            {t('Total:')}{' '}<strong>{qErr ? '—' : formatRupees(total)}</strong>
          </p>
          <ErrorNote>{error}</ErrorNote>
          <div className="actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              {t('Cancel')}</button>
            <button type="submit" className="btn btn-primary" disabled={Boolean(qErr)}>
              {t('Review order')}</button>
          </div>
        </form>
      ) : (
        <div>
          <dl className="review">
            <div><dt>{t('Item')}</dt><dd>{listing.name}</dd></div>
            <div><dt>{t('Quantity')}</dt><dd>{plural(n, listing.unit)}</dd></div>
            <div><dt>{t('Price')}</dt><dd>{formatRupees(listing.price_per_unit)}{' '}{t('per')}{' '}{t(listing.unit)}</dd></div>
            <div><dt>{t('Total')}</dt><dd><strong data-testid="review-total">{formatRupees(total)}</strong></dd></div>
            <div><dt>{t('Seller')}</dt><dd>{sellerName}, {areaName}</dd></div>
            <div><dt>{t('Pickup window')}</dt><dd>{listing.pickup_window}</dd></div>
            {note && <div><dt>{t('Note')}</dt><dd>{note}</dd></div>}
          </dl>
          <p className="note">
            <strong>{t('No payment now.')}</strong>{' '}{t('You pay')}{' '}{sellerName}{' '}{t('directly when you pick up. Stock is only held for you after the seller accepts.')}</p>
          <div className="actions">
            <button type="button" className="btn btn-secondary" onClick={() => setStep('enter')} disabled={busy}>
              {t('← Change')}</button>
            <button type="button" className="btn btn-primary" onClick={submit} disabled={busy}>
              {busy ? t('Sending request…') : t('Send request')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function SwapDialog({
  listing,
  myShopId,
  sellerName,
  onClose,
  onPlaced,
}: {
  listing: Listing;
  myShopId: string;
  sellerName: string;
  onClose: () => void;
  onPlaced: (msg: string) => void;
}) {
  const mine = useAsync(() => getMyListings(myShopId), [myShopId]);
  const [qty, setQty] = useState('1');
  const [offerId, setOfferId] = useState('');
  const [offerQty, setOfferQty] = useState('1');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offerable = (mine.data ?? []).filter((l) => l.quantity_available > 0);
  const offered = offerable.find((l) => l.id === offerId);
  const qErr = quantityError(qty, listing.quantity_available, listing.unit);
  const oErr = offered ? quantityError(offerQty, offered.quantity_available, offered.unit) : 'Choose one of your listings.';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (qErr || oErr || !offered) return;
    setBusy(true);
    setError(null);
    try {
      await offerSwap(listing.id, Number(qty), offered.id, Number(offerQty), note);
      onPlaced(
        t('Swap offered: {give} for {get}. Wait for {shop} to accept.', { give: itemQty(offered.name, Number(offerQty), offered.unit), get: itemQty(listing.name, Number(qty), listing.unit), shop: sellerName }),
      );
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={t('Offer a swap for {item}', { item: listing.name })} onClose={onClose}>
      {mine.loading ? (
        <Loading />
      ) : offerable.length === 0 ? (
        <Empty title={t('You have no stock to offer yet.')}>
          <p>
            <Link to="/list">{t('List some extra stock')}</Link>{' '}{t('first, then come back to offer it in a swap.')}</p>
        </Empty>
      ) : (
        <form onSubmit={submit} noValidate>
          <p>{t('Instead of paying, offer some of your own listed stock. Nothing is held until')}{' '}{sellerName}{' '}{t('accepts.')}</p>
          <Field label={t('You want ({unit})', { unit: t(unitPlural(listing.unit)) })} htmlFor="swap-qty" error={qErr}>
            <input id="swap-qty" type="number" inputMode="numeric" min={1} step={1} max={listing.quantity_available} value={qty} onChange={(e) => setQty(e.target.value)} />
          </Field>
          <Field label={t('You offer')} htmlFor="swap-offer">
            <select id="swap-offer" value={offerId} onChange={(e) => setOfferId(e.target.value)}>
              <option value="">{t('Choose one of your listings…')}</option>
              {offerable.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({plural(l.quantity_available, l.unit)}{' '}{t('available)')}</option>
              ))}
            </select>
          </Field>
          {offered && (
            <Field label={t('How many {unit} you offer', { unit: t(unitPlural(offered.unit)) })} htmlFor="swap-offer-qty" error={oErr}>
              <input id="swap-offer-qty" type="number" inputMode="numeric" min={1} step={1} max={offered.quantity_available} value={offerQty} onChange={(e) => setOfferQty(e.target.value)} />
            </Field>
          )}
          <Field label={t('Note to seller (optional)')} htmlFor="swap-note">
            <input id="swap-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <ErrorNote>{error}</ErrorNote>
          <div className="actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              {t('Cancel')}</button>
            <button type="submit" className="btn btn-primary" disabled={busy || Boolean(qErr || oErr)}>
              {busy ? t('Sending…') : t('Send swap offer')}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
