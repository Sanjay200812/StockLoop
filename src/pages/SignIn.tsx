import { t } from '../lib/i18n';
import { useState } from 'react';
import { signInWithPhoneCode } from '../lib/firebase';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { db } from '../lib/supabase';
import { accountStatus } from '../lib/api';
import { formatMobile, friendlyAuthError, normalizeMobile } from '../lib/format';
import { useSession } from '../lib/session';
import { EMAIL_RE } from '../components/AccountForm';
import { GoogleButton } from '../components/GoogleButton';
import { ErrorNote, Field, Loading, SuccessNote } from '../components/ui';
import { PasswordInput } from '../components/PasswordInput';
import { savedAccounts, switchToAccount } from '../lib/accounts';

type Tab = 'email' | 'mobile';

/**
 * Sign in. Two tabs side by side:
 *   Sign in        → email + password. If the password is refused, we check whether the
 *                    email has an account at all; if not, you go to Create account.
 *   Mobile number  → mobile + 6-digit code, only for numbers that already have an account.
 *                    An unknown number goes to Create account; no
 *                    login is made.
 * Continue with Google sits below both. After Google, /setup asks to create an account
 * if that Google account doesn't have a StockLoop shop yet.
 */
export default function SignIn() {
  const { loading, session, shop } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [tab, setTab] = useState<Tab>('email');
  const [busy, setBusy] = useState<'email' | 'sms' | 'verify' | 'resend' | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mobile, setMobile] = useState('');
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(
    (location.state as { notice?: string } | null)?.notice ??
      (new URLSearchParams(location.search).get('add')
        ? 'Sign in to the other account. Your first account stays signed in; switch any time from the account menu.'
        : null),
  );
  // Supabase puts an error in the address bar if a Google sign-in or an email link failed.
  const [error, setError] = useState<string | null>(() => {
    const p = new URLSearchParams(window.location.search);
    const msg = p.get('error_description') || p.get('error');
    return msg ? t('Sign-in did not finish: {why}', { why: msg }) : null;
  });

  if (loading) return <Loading />;
  // Signed in: go in if there is a shop, otherwise /setup asks to create the account.
  if (session) return <Navigate to={shop ? '/' : '/setup'} replace />;

  function reset(next?: Tab) {
    setError(null);
    setInfo(null);
    setUnconfirmed(null);
    if (next) setTab(next);
  }

  async function signInWithEmail(e: React.FormEvent) {
    e.preventDefault();
    reset();
    const addr = email.trim().toLowerCase();
    if (!EMAIL_RE.test(addr)) return setError('Enter a valid email address.');
    if (!password) return setError('Enter your password.');
    setBusy('email');
    try {
      const { error } = await db().auth.signInWithPassword({ email: addr, password });
      if (!error) return; // Signed in: this page now sends you on.
      if (/Email not confirmed/i.test(error.message)) {
        setUnconfirmed(addr);
        return setError('Please confirm your email first: open the link we sent you.');
      }
      if (!/Invalid login credentials/i.test(error.message)) throw error;
      // The password was refused. Is there an account with this email at all?
      switch (await accountStatus({ email: addr })) {
        case 'none':
          return navigate('/signup', { state: { email: addr, notice: t('No account uses {email} yet. Create your account below.', { email: addr }) } });
        case 'password':
          return setError('Wrong password. Try again, or tap "Forgot password?".');
        case 'google':
          return setError('This email signs in with Google. Tap "Continue with Google" below, or use "Forgot password?" to set a password.');
        case 'mobile':
          return setError('This email belongs to an account that signs in with its mobile number. Use the "Mobile number" tab.');
        default:
          throw error;
      }
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(null);
    }
  }

  async function resendConfirmation() {
    if (!unconfirmed) return;
    setBusy('resend');
    try {
      const { error } = await db().auth.resend({ type: 'signup', email: unconfirmed, options: { emailRedirectTo: `${window.location.origin}/signin` } });
      if (error) throw error;
      setError(null);
      setInfo(t('We sent a new confirmation link to {email}.', { email: unconfirmed }));
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(null);
    }
  }

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault();
    reset();
    const phone = normalizeMobile(mobile);
    if (!phone) return setError('Enter a 10-digit mobile number, like 98480 12345.');
    setBusy('sms');
    try {
      // Check first, so an unknown number goes to Create account.
      const status = await accountStatus({ phone });
      if (status === 'none') {
        return navigate('/signup', { state: { phone, notice: t('No account uses {email} yet. Create your account below.', { email: formatMobile(phone) }) } });
      }
      setCodeSentTo(phone);
      setCode('');
      setInfo(t('Code sent to {phone}. Enter the 6-digit code below.', { phone: formatMobile(phone) }));
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(null);
    }
  }

  async function verifyCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!codeSentTo) return;
    const token = code.replace(/\s/g, '');
    if (!/^\d{6}$/.test(token)) return setError('Enter the 6-digit code.');
    setBusy('verify');
    try {
      const result = await signInWithPhoneCode(codeSentTo, token);
      if (result.status === 'new') {
        return navigate('/signup', { state: { phone: codeSentTo, notice: t('{phone} is verified. Create your account below.', { phone: formatMobile(codeSentTo) }) } });
      }
      // Signed in: this page now sends you on.
    } catch (err) {
      setInfo(null);
      setError(friendlyAuthError(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="narrow" aria-labelledby="signin-title">
      <h1 id="signin-title">{t('Sign in to StockLoop')}</h1>
      <div className="card auth-card">
        <div className="method-switch" role="tablist" aria-label={t('How to sign in')}>
          <button type="button" role="tab" id="tab-email" aria-controls="panel-email" aria-selected={tab === 'email'} className={tab === 'email' ? 'on' : ''} onClick={() => reset('email')}>
            {t('Sign in')}</button>
          <button type="button" role="tab" id="tab-mobile" aria-controls="panel-mobile" aria-selected={tab === 'mobile'} className={tab === 'mobile' ? 'on' : ''} onClick={() => reset('mobile')}>
            {t('Mobile number')}</button>
        </div>

        <SavedAccountsList onError={setError} />
        <ErrorNote>{error}</ErrorNote>
        <SuccessNote>{info}</SuccessNote>
        {unconfirmed && (
          <p>
            <button type="button" className="link" onClick={() => void resendConfirmation()} disabled={busy !== null}>
              {busy === 'resend' ? t('Sending…') : t('Send the confirmation link again')}
            </button>
          </p>
        )}

        {tab === 'email' ? (
          <form id="panel-email" role="tabpanel" aria-labelledby="tab-email" className="auth-form" onSubmit={signInWithEmail} noValidate>
            <Field label={t('Email')} htmlFor="auth-email">
              <input id="auth-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label={t('Password')} htmlFor="auth-password">
              <PasswordInput id="auth-password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <div className="actions">
              <Link to="/forgot-password" state={{ email: email.trim() }}>{t('Forgot password?')}</Link>
              <button type="submit" className="btn btn-primary" disabled={busy !== null}>
                {busy === 'email' ? t('Signing in…') : t('Sign in')}
              </button>
            </div>
          </form>
        ) : !codeSentTo ? (
          <form id="panel-mobile" role="tabpanel" aria-labelledby="tab-mobile" className="auth-form" onSubmit={sendCode} noValidate>
            <Field label={t('Mobile number')} htmlFor="auth-mobile" hint={t('The number on your StockLoop account. Then enter your 6-digit code.')}>
              <input id="auth-mobile" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="98480 12345" value={mobile} onChange={(e) => setMobile(e.target.value)} />
            </Field>
            <div className="actions">
              <span />
              <button type="submit" className="btn btn-primary" disabled={busy !== null}>
                {busy === 'sms' ? t('Sending code…') : t('Send code')}
              </button>
            </div>
          </form>
        ) : (
          <form id="panel-mobile" role="tabpanel" aria-labelledby="tab-mobile" className="auth-form" onSubmit={verifyCode} noValidate>
            <Field label={t('6-digit code sent to {phone}', { phone: formatMobile(codeSentTo) })} htmlFor="auth-code" hint={<span className="demo-code">{t('For demo, use code')} <strong>123456</strong></span>}>
              <input id="auth-code" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            </Field>
            <div className="actions">
              <button type="button" className="link" onClick={() => { setCodeSentTo(null); setInfo(null); setError(null); }} disabled={busy === 'verify'}>
                {t('Change number')}</button>

              <button type="submit" className="btn btn-primary" disabled={busy !== null || code.length !== 6}>
                {busy === 'verify' ? t('Checking…') : t('Verify and sign in')}
              </button>
            </div>
          </form>
        )}

        <p className="divider" role="separator">
          <span>{t('or')}</span>
        </p>
        <GoogleButton onError={(m) => { setInfo(null); setError(m); }} disabled={busy !== null} />
      </div>
      <p>
        {t('New to StockLoop?')}{' '}<Link to="/signup">{t('Create account')}</Link>
      </p>
    </section>
  );
}

/** Accounts already signed in on this browser: one tap to continue, no password. */
function SavedAccountsList({ onError }: { onError: (m: string) => void }) {
  const [list, setList] = useState(savedAccounts);
  const [busy, setBusy] = useState<string | null>(null);
  if (!list.length) return null;
  return (
    <div className="saved-accounts">
      <p className="muted small">{t('Signed in on this browser')}</p>
      {list.map((a) => (
        <button
          key={a.userId}
          type="button"
          className="saved-account"
          disabled={busy !== null}
          onClick={async () => {
            setBusy(a.userId);
            if (await switchToAccount(a.userId)) {
              window.location.assign('/');
              return;
            }
            setBusy(null);
            setList(savedAccounts());
            onError('That account was signed out. Please sign in to it again below.');
          }}
        >
          <span className="avatar avatar-small" aria-hidden="true">{(a.shopName || a.email || '?').charAt(0).toUpperCase()}</span>
          <span className="acct-switch-text">
            <strong>{a.shopName ?? t('StockLoop account')}</strong>
            {a.email && <span className="muted small">{a.email}</span>}
          </span>
          <span className="saved-account-go">{busy === a.userId ? t('Opening…') : t('Continue')}</span>
        </button>
      ))}
    </div>
  );
}
