import { t } from './lib/i18n';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AccountSwitcher } from './components/AccountSwitcher';
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { isConfigured } from './lib/supabase';
import { useSession } from './lib/session';
import { useScrolled } from './lib/useReveal';
import type { Shop } from './lib/types';
import { Empty, Loading } from './components/ui';
import { Logo } from './components/Logo';
import { IntroSplash } from './components/IntroSplash';
import { AskAiFloating } from './components/StockAssistant';
import { LanguageAsk, LanguagePicker, LanguageSwitch } from './components/Language';
import { useSpotlight } from './components/HeroArt';
import { useLanguage } from './lib/i18n';
import { useBasket } from './lib/basket';
import {
  BoxIcon,
  CartIcon,
  ChevronDownIcon,
  CloseIcon,
  DealsIcon,
  HeartIcon,
  ListIcon,
  LogoutIcon,
  MailIcon,
  SearchIcon,
  UserIcon,
} from './components/Icons';
import FindStock from './pages/FindStock';
import ListStock from './pages/ListStock';
import AskForStock from './pages/AskForStock';
import MyDeals from './pages/MyDeals';
import SignIn from './pages/SignIn';
import SignUp from './pages/SignUp';
import VerifyMobile from './pages/VerifyMobile';
import ForgotPassword from './pages/ForgotPassword';
import SetupShop from './pages/SetupShop';
import ResetPassword from './pages/ResetPassword';
import Cart from './pages/Cart';
import Saved from './pages/Saved';
import Account from './pages/Account';
import Contact from './pages/Contact';

/** Sign-in and account pages show only the logo: no menu, no other options. */
const AUTH_PAGES = ['/signin', '/signup', '/setup', '/verify-mobile', '/forgot-password', '/reset-password'];

export default function App() {
  const { pathname } = useLocation();
  useScrolled();
  useEffect(() => {
    void window.scrollTo(0, 0);
  }, [pathname]);
  const authPage = AUTH_PAGES.includes(pathname);
  useSpotlight();
  useEffect(() => {
    document.documentElement.classList.toggle('auth-page', authPage);
  }, [authPage]);
  const { needsChoice } = useLanguage();
  // The intro plays only once per visit, so remember across a language change that it is over.
  const [introDone, setIntroDone] = useState(() => {
    try {
      return Boolean(sessionStorage.getItem('stockloop-intro-done'));
    } catch {
      return false;
    }
  });
  const endIntro = useCallback(() => {
    try {
      sessionStorage.setItem('stockloop-intro-done', '1');
    } catch {
      /* ignore */
    }
    setIntroDone(true);
  }, []);
  if (!isConfigured) return <NotConfigured />;
  return (
    <>
      <IntroSplash onDone={endIntro} />
      {needsChoice && introDone && pathname === '/' && <LanguageAsk />}
      <a href="#main" className="skip-link">
        {t('Skip to content')}</a>
      {authPage ? <AuthHeader /> : <Header />}
      <main id="main" className={authPage ? 'container auth-main' : 'container'}>
        <Routes>
          <Route path="/" element={<FindStock />} />
          <Route path="/list" element={<NeedShop>{(shop) => <ListStock shop={shop} />}</NeedShop>} />
          <Route path="/ask" element={<NeedShop>{(shop) => <AskForStock shop={shop} />}</NeedShop>} />
          <Route path="/deals" element={<NeedShop>{(shop) => <MyDeals shop={shop} />}</NeedShop>} />
          <Route path="/cart" element={<NeedShop>{(shop) => <Cart shop={shop} />}</NeedShop>} />
          <Route path="/saved" element={<NeedShop>{() => <Saved />}</NeedShop>} />
          <Route path="/account" element={<NeedShop>{(shop) => <Account shop={shop} />}</NeedShop>} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/signin" element={<SignIn />} />
          <Route path="/signup" element={<SignUp />} />
          <Route path="/setup" element={<SetupShop />} />
          <Route path="/verify-mobile" element={<VerifyMobile />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="*" element={<Empty title={t('Page not found.')}><Link to="/">{t('Go to Find Stock')}</Link></Empty>} />
        </Routes>
      </main>
      {!authPage && <Footer />}
      {!authPage && <AskAiFloating />}
    </>
  );
}

function AuthHeader() {
  return (
    <header className="site-header auth-header">
      <div className="container header-inner">
        <Link to="/" className="brand" aria-label={t('StockLoop home')}>
          <Logo tagline={false} />
        </Link>
        <LanguagePicker />
      </div>
    </header>
  );
}

const MENU: { to: string; label: string; Icon: typeof SearchIcon; end?: boolean }[] = [
  { to: '/', label: 'Find Stock', Icon: SearchIcon, end: true },
  { to: '/list', label: 'List Extra Stock', Icon: BoxIcon },
  { to: '/ask', label: 'Request an Item', Icon: ListIcon },
  { to: '/deals', label: 'My Deals', Icon: DealsIcon },
];

function initial(name: string | undefined) {
  return (name ?? '').trim().charAt(0).toUpperCase() || 'S';
}

function Header() {
  const { session, loading } = useSession();
  const { cartCount, saved } = useBasket();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const menuButton = useRef<HTMLButtonElement>(null);

  const closeMenu = useCallback(() => {
    setOpen(false);
    menuButton.current?.focus();
  }, []);

  // Close the side menu when the page changes (not when the area in the address changes,
  // which happens by itself when your location is found).
  useEffect(() => setOpen(false), [pathname]);

  return (
    <>
      <header className="site-header">
        <div className="container header-inner">
          <button
            ref={menuButton}
            type="button"
            className="menu-btn"
            aria-label={t('Open menu')}
            aria-expanded={open}
            aria-controls="side-menu"
            onClick={() => setOpen(true)}
          >
            <span className="burger" aria-hidden="true" />
          </button>
          <Link to="/" className="brand" aria-label={t('StockLoop home')}>
            <Logo />
          </Link>
          <nav className="nav nav-wide" aria-label={t('Main')}>
            {MENU.map((m) => (
              <NavLink key={m.to} to={m.to} end={m.end}>
                {t(m.label)}
              </NavLink>
            ))}
          </nav>
          <div className="account">
            {loading ? null : session ? (
              <>
                <NavLink to="/saved" className="head-icon wide-only" aria-label={`Saved items${saved.length ? `, ${saved.length}` : ''}`}>
                  <HeartIcon size={22} />
                  {saved.length > 0 && <span className="badge-dot">{saved.length}</span>}
                </NavLink>
                <NavLink to="/cart" className="head-icon" aria-label={`Cart${cartCount ? `, ${cartCount} items` : ''}`} data-testid="cart-link">
                  <CartIcon size={22} />
                  {cartCount > 0 && (
                    <span className="badge-dot" key={cartCount}>
                      {cartCount}
                    </span>
                  )}
                </NavLink>
                <AccountMenu />
              </>
            ) : (
              <span className="header-actions">
                <LanguagePicker />
                <Link className="btn btn-ghost btn-small" to="/signin">
                  {t('Sign in')}</Link>
                <Link className="btn btn-primary btn-small wide-only" to="/signup">
                  {t('Create account')}</Link>
              </span>
            )}
          </div>
        </div>
      </header>
      <SideMenu open={open} onClose={closeMenu} />
    </>
  );
}

/** The account button at the top right and its menu, like a shopping site's "Hello, name" menu. */
function AccountMenu() {
  const { shop, signOut } = useSession();
  const { cartCount, saved } = useBasket();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!shop)
    return (
      <Link className="btn btn-primary btn-small" to="/setup" data-testid="signed-in-shop">
        {t('Finish your account')}</Link>
    );

  return (
    <div className="acct" ref={box}>
      <button
        type="button"
        className="acct-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        data-testid="signed-in-shop"
        title={`Signed in as ${shop.name}`}
      >
        <span className="avatar" aria-hidden="true">
          {initial(shop.name)}
        </span>
        <span className="acct-text">
          <span className="signed-in-label">{t('Signed in as')}</span>
          <strong>{shop.name}</strong>
        </span>
        <ChevronDownIcon size={16} className="acct-chev" />
      </button>
      {open && (
        <div className="acct-menu" role="menu" aria-label={t('Account')}>
          <div className="acct-menu-head">
            <span className="avatar" aria-hidden="true">
              {initial(shop.name)}
            </span>
            <span>
              <strong>{shop.name}</strong>
              <span className="muted small">{t('Your business account')}</span>
            </span>
          </div>
          <Link role="menuitem" to="/account">
            <UserIcon size={18} />{' '}{t('My account')}</Link>
          <Link role="menuitem" to="/deals">
            <DealsIcon size={18} />{' '}{t('My Deals')}</Link>
          <Link role="menuitem" to="/cart">
            <CartIcon size={18} />{' '}{t('Cart')}{cartCount ? ` (${cartCount})` : ''}
          </Link>
          <Link role="menuitem" to="/saved">
            <HeartIcon size={18} />{' '}{t('Saved items')}{saved.length ? ` (${saved.length})` : ''}
          </Link>
          <Link role="menuitem" to="/list">
            <BoxIcon size={18} />{' '}{t('My listings')}</Link>
          <Link role="menuitem" to="/contact">
            <MailIcon size={18} />{' '}{t('Contact us')}</Link>
          <LanguageSwitch compact />
          <AccountSwitcher itemRole="menuitem" onDone={() => setOpen(false)} />
          <button
            type="button"
            role="menuitem"
            className="acct-signout"
            onClick={async () => {
              setOpen(false);
              navigate('/');
              await signOut();
            }}
          >
            <LogoutIcon size={18} />{' '}{t('Sign out')}</button>
        </div>
      )}
    </div>
  );
}

/** Phone and tablet menu: slides in from the side. */
function SideMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { session, shop, signOut } = useSession();
  const { cartCount, saved } = useBasket();
  const navigate = useNavigate();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    document.documentElement.classList.add('menu-open');
    panel.current?.querySelector<HTMLElement>('a, button')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      document.documentElement.classList.remove('menu-open');
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const extra: { to: string; label: string; Icon: typeof CartIcon; end?: boolean }[] = session
    ? [
        { to: '/cart', label: `${t('Cart')}${cartCount ? ` (${cartCount})` : ''}`, Icon: CartIcon },
        { to: '/saved', label: `${t('Saved items')}${saved.length ? ` (${saved.length})` : ''}`, Icon: HeartIcon },
        { to: '/account', label: 'My account', Icon: UserIcon },
      ]
    : [];

  return (
    <div className={`drawer${open ? ' open' : ''}`} id="side-menu" inert={!open}>
      <div className="drawer-backdrop" onClick={onClose} />
      <div className="drawer-panel" ref={panel} role="dialog" aria-modal="true" aria-label={t('Menu')}>
        <div className="drawer-head">
          <Logo tagline={false} />
          <button type="button" className="drawer-close" aria-label={t('Close menu')} onClick={onClose}>
            <CloseIcon size={20} />
          </button>
        </div>
        {session && shop && (
          <Link to="/account" className="drawer-shop" onClick={onClose}>
            <span className="avatar" aria-hidden="true">
              {initial(shop.name)}
            </span>
            <span>
              <span className="muted small">{t('Signed in as')}</span>
              <strong>{shop.name}</strong>
            </span>
          </Link>
        )}
        <nav aria-label={t('Menu')} className="drawer-nav">
          {[...MENU, ...extra].map((m) => (
            <NavLink key={m.to} to={m.to} end={m.end} onClick={onClose}>
              <m.Icon size={20} className="drawer-icon" />
              {t(m.label)}
            </NavLink>
          ))}
          <NavLink to="/contact" onClick={onClose}>
            <MailIcon size={20} className="drawer-icon" />
            {t('Contact us')}</NavLink>
        </nav>
        <div className="drawer-foot">
          <LanguageSwitch />
          {session && <AccountSwitcher onDone={onClose} />}
          {session ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={async () => {
                onClose();
                navigate('/');
                await signOut();
              }}
            >
              <LogoutIcon size={18} />{' '}{t('Sign out')}</button>
          ) : (
            <>
              <Link className="btn btn-primary" to="/signup" onClick={onClose}>
                {t('Create account')}</Link>
              <Link className="btn btn-ghost" to="/signin" onClick={onClose}>
                {t('Sign in')}</Link>
            </>
          )}
          <p className="muted small">{t('Payment happens offline at pickup.')}</p>
        </div>
      </div>
    </div>
  );
}

function Footer() {
  const year = new Date().getFullYear();
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div className="footer-brand">
          <Logo />
          <p className="muted small">{t('Shops in your neighbourhood buy, sell and swap spare stock. Collect it the same day and pay the seller in person.')}</p>
        </div>
        <nav aria-label={t('Shop')}>
          <h2>{t('Shop')}</h2>
          <Link to="/">{t('Find Stock')}</Link>
          <Link to="/list">{t('List Extra Stock')}</Link>
          <Link to="/ask">{t('Request an Item')}</Link>
        </nav>
        <nav aria-label={t('Your account')}>
          <h2>{t('Your account')}</h2>
          <Link to="/account">{t('My account')}</Link>
          <Link to="/deals">{t('My Deals')}</Link>
          <Link to="/cart">{t('Cart')}</Link>
          <Link to="/saved">{t('Saved items')}</Link>
        </nav>
        <nav aria-label={t('Help')}>
          <h2>{t('Help')}</h2>
          <Link to="/contact">{t('Contact us')}</Link>
          <span className="muted small">{t('You pay the seller in person when you collect. StockLoop never handles your money.')}</span>
          <LanguageSwitch />
        </nav>
      </div>
      <div className="container footer-bottom muted small">© {year} StockLoop</div>
    </footer>
  );
}

/** Pages that act on behalf of a shop need a signed-in user who belongs to one. */
function NeedShop({ children }: { children: (shop: Shop) => ReactNode }) {
  const { loading, session, shop } = useSession();
  if (loading) return <Loading />;
  if (!session)
    return (
      <Empty title={t('Sign in to continue.')}>
        <p>{t('You can browse stock without an account, but listing, asking and ordering need a shop account.')}</p>
        <p className="actions">
          <Link className="btn btn-primary" to="/signup">{t('Create account')}</Link>
          <Link className="btn btn-ghost" to="/signin">{t('Sign in')}</Link>
        </p>
      </Empty>
    );
  if (!shop)
    return (
      <Empty title={t('Create your StockLoop account first.')}>
        <Link className="btn btn-primary" to="/setup">{t('Create account')}</Link>
      </Empty>
    );
  return <>{children(shop)}</>;
}

function NotConfigured() {
  return (
    <main className="container narrow">
      <h1>{t('StockLoop is not connected yet')}</h1>
      <p>
        {t('Create a file named')}{' '}<code>.env.local</code>{' '}{t('in the project folder (copy')}{' '}<code>.env.example</code>{t(') and set')}{' '}
        <code>VITE_SUPABASE_URL</code>{' '}{t('and')}{' '}<code>VITE_SUPABASE_PUBLISHABLE_KEY</code>{' '}{t('from your Supabase project\'s API settings. Then restart')}{' '}<code>npm run dev</code>.
      </p>
      <p>{t('Only use the publishable key. Never put a secret or service_role key in this app.')}</p>
    </main>
  );
}
