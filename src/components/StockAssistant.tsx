import { t, useLanguage } from '../lib/i18n';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getAreas } from '../lib/api';
import { formatRupees, plural } from '../lib/format';
import { rememberedArea } from '../lib/location';
import { isClear, readLocal, type AreaLike } from '../lib/readLocal';
import { sortStock, type Hit } from '../lib/searchTerms';
import { useSession } from '../lib/session';
import { getAreaStock, ownWords, readQuestion, searchFor, shopNameOf, type AssistantListing, type StockIntent } from '../lib/stockAssistant';
import { useVoiceSearch, voiceAvailability, type VoiceError, type VoiceLang } from '../lib/useVoiceSearch';
import { ArrowRightIcon, MicIcon, SparkIcon } from './Icons';
import { Modal } from './ui';
import { ItemPhoto } from './ItemPhoto';

type Props = {
  /** The area chosen on Find Stock, or null if none yet. */
  areaId: string | null;
  areaName: string;
  /** Every supported area (for "in Guntur" and for choosing one). */
  areas: AreaLike[];
  /** Open a store's page (in the area it was found in) with the item searched. */
  onOpen: (shopId: string, query: string, areaId: string) => void;
  /** Close the panel and choose another area. */
  onOtherArea: () => void;
};

/** Close the panel when the signed-in account changes (that also stops listening). */
function useOpenForThisAccount() {
  const [open, setOpen] = useState(false);
  const { session } = useSession();
  const user = session?.user.id ?? '';
  const openedFor = useRef(user);
  useEffect(() => {
    if (open && openedFor.current !== user) setOpen(false);
  }, [user, open]);
  return {
    open,
    show: () => {
      openedFor.current = user;
      setOpen(true);
    },
    hide: () => setOpen(false),
  };
}

/** "Ask AI" button beside the normal search on Find Stock. */
export function StockAssistant(props: Props) {
  const panel = useOpenForThisAccount();
  return (
    <>
      <button type="button" className="btn btn-ghost stock-ai-trigger" aria-haspopup="dialog" onClick={panel.show}>
        <SparkIcon size={18} />
        {t('Ask AI')}
      </button>
      {panel.open && <StockAssistantDialog {...props} onClose={panel.hide} />}
    </>
  );
}

/** Ask Find Stock (wherever it is) to open its area chooser. */
export const CHOOSE_AREA_EVENT = 'stockloop:choose-area';

/** Floating "Ask AI" button, on every page except the sign-in pages. */
export function AskAiFloating() {
  const panel = useOpenForThisAccount();
  const navigate = useNavigate();
  const { search } = useLocation();
  const [areas, setAreas] = useState<AreaLike[] | null>(null);
  useEffect(() => {
    if (!panel.open || areas) return;
    let live = true;
    getAreas()
      .then((list) => live && setAreas(list))
      .catch(() => live && setAreas([]));
    return () => {
      live = false;
    };
  }, [panel.open, areas]);
  const areaId = new URLSearchParams(search).get('area') || rememberedArea();
  const area = areas?.find((a) => a.id === areaId);
  return (
    <>
      {!panel.open && (
        <button type="button" className="ai-fab" aria-haspopup="dialog" onClick={panel.show} data-testid="ai-fab">
          <SparkIcon size={20} />
          <span>{t('Ask AI')}</span>
        </button>
      )}
      {panel.open && areas && (
        <StockAssistantDialog
          areaId={area ? area.id : null}
          areaName={area?.name ?? ''}
          areas={areas}
          onOpen={(shop, q, inArea) => navigate('/?' + new URLSearchParams({ area: inArea, shop, q }).toString())}
          onOtherArea={() => {
            navigate('/');
            window.setTimeout(() => window.dispatchEvent(new Event(CHOOSE_AREA_EVENT)), 0);
          }}
          onClose={panel.hide}
        />
      )}
    </>
  );
}

const VOICE_LANGS: { code: VoiceLang; label: string; app: string }[] = [
  { code: 'en-IN', label: 'English', app: 'en' },
  { code: 'te-IN', label: 'తెలుగు', app: 'te' },
  { code: 'hi-IN', label: 'हिंदी', app: 'hi' },
];
const EXAMPLE: Record<VoiceLang, string> = {
  'en-IN': 'I need 8 packs of takeaway boxes',
  'te-IN': 'నాకు ఎనిమిది ప్యాకెట్ల టేక్‌అవే బాక్సులు కావాలి',
  'hi-IN': 'मुझे टेकअवे बॉक्स के आठ पैक चाहिए',
};
/** Big tappable items, so people can search without typing or speaking. */
const QUICK_ITEMS = ['takeaway boxes', 'paper cups', 'sugar', 'rice', 'tea powder', 'sunflower oil'];
const VOICE_OK = 'stockloop-voice-ok';

const voiceProblem: Record<VoiceError, string> = {
  unsupported: 'Voice search does not work in this browser.',
  insecure: 'Voice search needs a secure (https) page.',
  offline: 'Voice search needs the internet. You look offline.',
  blocked: 'The microphone is blocked for this site. Allow it in your browser settings to speak.',
  'no-mic': 'No microphone was found.',
  'no-speech': 'I did not hear anything.',
  language: 'Speech in this language does not work in this browser. Try English, or type.',
  failed: 'Voice search stopped. Please try again.',
};

/**
 * Find stock with AI, by speaking or typing. Clear requests are searched
 * directly; only unclear wording is sent (as text) to the AI, once. Every result
 * is a real listing, and nothing is ordered or posted from here.
 */
export function StockAssistantDialog({ areaId, areaName, areas, onOpen, onOtherArea, onClose }: Props & { onClose: () => void }) {
  const { lang } = useLanguage();
  const [question, setQuestion] = useState('');
  const [youSaid, setYouSaid] = useState<{ text: string; voice: boolean } | null>(null);
  const [asked, setAsked] = useState<StockIntent | null>(null);
  const [shown, setShown] = useState<StockIntent | null>(null);
  const [rows, setRows] = useState<AssistantListing[]>([]);
  const [searchArea, setSearchArea] = useState<AreaLike | null>(areaId ? { id: areaId, name: areaName } : null);
  const [needArea, setNeedArea] = useState<{ text: string; voice: boolean } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [unclear, setUnclear] = useState(false);
  const controller = useRef<AbortController | null>(null);

  const [voiceLang, setVoiceLang] = useState<VoiceLang>(() => VOICE_LANGS.find((v) => v.app === lang)?.code ?? 'en-IN');
  const [usedVoice] = useState(() => {
    try {
      return localStorage.getItem(VOICE_OK) === '1';
    } catch {
      return false;
    }
  });
  const available = voiceAvailability();
  const voice = useVoiceSearch((text) => {
    setQuestion(text);
    void search(text, true);
  });

  useEffect(() => () => controller.current?.abort(), []);

  function close() {
    controller.current?.abort();
    voice.cancel();
    onClose();
  }

  /** The one search used by speaking, typing and the suggestions. */
  async function search(text: string, spoken: boolean, chosen?: AreaLike) {
    const q = text.trim();
    if (!q) return;
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setYouSaid({ text: q, voice: spoken });
    setError('');
    setUnclear(false);
    setAsked(null);
    setShown(null);
    setNeedArea(null);

    const read = readLocal(q, areas);
    // Keep the chosen area, unless another supported area was clearly named.
    const area = chosen ?? read.area ?? (areaId ? { id: areaId, name: areaName } : null);
    if (!area) {
      setNeedArea({ text: q, voice: spoken });
      return;
    }
    setSearchArea(area);
    setPending(true);
    try {
      const stock = await getAreaStock(area.id, request.signal);
      let intent: StockIntent;
      if (isClear(read, stock.map((r) => r.name))) {
        // Clear request: search directly, no AI.
        intent = { query: read.query, quantity: read.quantity, unit: read.unit, aliases: read.aliases, related: read.related };
      } else {
        // Unclear wording: ask the AI once to read it (text only; it never sees stock).
        try {
          const ai = await readQuestion(q, request.signal);
          intent = {
            ...ai,
            // What was clearly said is never changed by the AI.
            quantity: read.saidQuantity ? read.quantity : ai.quantity,
            unit: read.saidUnit ? read.unit : ai.unit,
          };
          const own = ownWords(q).join(' ');
          if (own && intent.query && !intent.aliases.includes(own) && own !== intent.query.toLowerCase()) intent.aliases = [...intent.aliases, own];
        } catch (err) {
          if (request.signal.aborted) return;
          if (!read.query) throw err;
          intent = { query: read.query, quantity: read.quantity, unit: read.unit, aliases: read.aliases, related: read.related };
        }
      }
      if (request.signal.aborted) return;
      if (!intent.query) setUnclear(true);
      setRows(stock);
      setAsked(intent);
      setShown(intent);
    } catch (err) {
      if (!request.signal.aborted) setError(err instanceof Error ? t(err.message) : t('Please try again.'));
    } finally {
      if (!request.signal.aborted) setPending(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (pending || !question.trim()) return;
    voice.cancel();
    void search(question, false);
  }

  function startVoice() {
    try {
      localStorage.setItem(VOICE_OK, '1');
    } catch {
      /* private mode */
    }
    voice.start(voiceLang);
  }

  function quick(item: string) {
    voice.cancel();
    setQuestion(item);
    void search(item, false);
  }

  const found = shown ? sortStock(rows, shown) : null;
  const full = found ? found.exact.filter((h) => h.enough) : [];
  const partly = found ? found.exact.filter((h) => !h.enough) : [];
  const want = shown ? (shown.unit ? plural(shown.quantity, shown.unit) : String(shown.quantity)) : '';
  const chips = asked ? asked.related.filter((r) => r !== shown?.query).slice(0, 4) : [];
  const where = searchArea ?? (areaId ? { id: areaId, name: areaName } : null);
  const requestLink = shown
    ? '/ask?' + new URLSearchParams({ item: shown.query, qty: String(shown.quantity), ...(shown.unit ? { unit: shown.unit } : {}), ...(where ? { area: where.id } : {}) }).toString()
    : '/ask';
  const otherArea = where && areaId && where.id !== areaId;
  const st = voice.state;
  const listening = st.kind === 'listening';
  const canSpeak = available !== 'unsupported';
  const view = (r: AssistantListing) => {
    close();
    onOpen(r.shop_id, r.name, where!.id);
  };
  const otherAreaNow = () => {
    close();
    onOtherArea();
  };
  const status =
    st.kind === 'listening' ? t('Listening…')
    : pending ? t('Searching nearby shops…')
    : st.kind === 'error' ? t(voiceProblem[st.reason])
    : '';

  return (
    <Modal title={t('Find stock with AI')} onClose={close}>
      <div className="ai-panel">
        <p className="ai-where">
          {where ? t('Searching in {area}', { area: where.name }) : t('You can choose the area after you ask.')}{' '}
          <button type="button" className="link-btn" onClick={otherAreaNow}>
            {t('Change area')}
          </button>
        </p>

        {canSpeak && (
          <div className={`ai-voice${listening ? ' on' : ''}`}>
            <button
              type="button"
              className="ai-mic"
              onClick={listening ? voice.done : startVoice}
              aria-pressed={listening}
              aria-label={listening ? t('Stop and search') : t('Speak to search')}
              data-testid="voice-btn"
            >
              <MicIcon size={34} />
            </button>
            <p className="ai-mic-label" aria-hidden="true">
              {listening ? t('Listening… tap to search') : t('Tap and say what you need')}
            </p>
            {listening ? (
              <div className="ai-live" data-testid="voice-listening">
                <p data-testid="voice-live" lang={voiceLang.slice(0, 2)}>
                  {st.heard || st.interim ? (
                    <>
                      {st.heard} <span className="muted">{st.interim}</span>
                    </>
                  ) : (
                    <span className="muted">“{EXAMPLE[voiceLang]}”</span>
                  )}
                </p>
                <button type="button" className="link-btn" onClick={voice.cancel}>
                  {t('Cancel')}
                </button>
              </div>
            ) : (
              <p className="muted small ai-example">
                {t('Try saying:')} <span lang={voiceLang.slice(0, 2)} data-testid="voice-example">“{EXAMPLE[voiceLang]}”</span>
              </p>
            )}
            <div className="voice-langs" role="group" aria-label={t('Language to speak')}>
              {VOICE_LANGS.map((v) => (
                <button
                  key={v.code}
                  type="button"
                  lang={v.app}
                  aria-pressed={voiceLang === v.code}
                  className={voiceLang === v.code ? 'on' : ''}
                  disabled={listening}
                  onClick={() => setVoiceLang(v.code)}
                >
                  {v.label}
                </button>
              ))}
            </div>
            {!usedVoice && (
              <p className="muted small ai-privacy" data-testid="voice-privacy">
                {t('Your browser turns your speech into text, and may use its online speech service. StockLoop does not record or keep any audio.')}
              </p>
            )}
          </div>
        )}

        {(st.kind === 'error' || !canSpeak) && (
          <div className="voice-panel voice-problem" data-testid="voice-problem">
            <p>
              <strong>{t(voiceProblem[st.kind === 'error' ? st.reason : 'unsupported'])}</strong>{' '}
              {(st.kind !== 'error' || !['no-speech', 'failed'].includes(st.reason)) && t('You can tap the text box and use the microphone key on your keyboard, or tap an item below.')}
            </p>
            {st.kind === 'error' && ['no-speech', 'failed', 'offline', 'language', 'no-mic'].includes(st.reason) && (
              <button type="button" className="btn btn-primary" onClick={() => voice.start(voiceLang)}>
                <MicIcon size={18} />
                {t('Try again')}
              </button>
            )}
          </div>
        )}

        <form className="ai-type" onSubmit={submit} role="search">
          <label htmlFor="stock-ai-question" className="sr-only">
            {t('What do you need?')}
          </label>
          <input
            id="stock-ai-question"
            data-autofocus={canSpeak ? undefined : true}
            value={question}
            maxLength={300}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={canSpeak ? t('Or type: 8 packs of takeaway boxes') : t('8 packs of takeaway boxes')}
            autoComplete="off"
            enterKeyHint="search"
          />
          <button className="ai-send" disabled={pending || !question.trim()} aria-label={t('Find stock')}>
            <ArrowRightIcon size={20} />
          </button>
        </form>

        {(!youSaid || st.kind === 'error' || !canSpeak) && (
          <div className="ai-chips quick-items" role="group" aria-label={t('Popular items')}>
            {QUICK_ITEMS.map((item) => (
              <button key={item} type="button" onClick={() => quick(item)}>
                {item}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Status changes are read out by screen readers. */}
      <p className="sr-only" role="status" aria-live="assertive">
        {status}
      </p>

      <div className="stock-ai-out" aria-live="polite" aria-busy={pending}>
        {youSaid && (
          <p className="chat-you" data-testid="ai-you">
            {youSaid.voice && <MicIcon size={16} />}
            <span lang={youSaid.voice ? voiceLang.slice(0, 2) : undefined}>{youSaid.text}</span>
          </p>
        )}
        {needArea && (
          <div className="voice-panel" data-testid="ai-choose-area">
            <p>
              <strong>{t('Which area should I search?')}</strong>
            </p>
            <div className="area-choices">
              {areas.map((a) => (
                <button key={a.id} type="button" className="btn btn-secondary" onClick={() => void search(needArea.text, needArea.voice, a)}>
                  {a.name}
                </button>
              ))}
            </div>
          </div>
        )}
        {pending && (
          <p className="ai-searching" data-testid="ai-searching">
            <span className="ai-spinner" aria-hidden="true" />
            {t('Searching nearby shops…')}
          </p>
        )}
        {otherArea && shown && <p className="note" data-testid="ai-other-area">{t('Searching in {area}, as you asked.', { area: where!.name })}</p>}
        {error && <p className="note note-error">{error}</p>}
        {(unclear || (shown && !shown.query)) && (
          <p className="note" data-testid="ai-unclear">{t('Tell me the item you need, and how much. For example “8 packs of takeaway boxes”.')}</p>
        )}
        {shown && shown.query && found && (
          <>
            <p className="stock-ai-asked" data-testid="ai-asked">
              {t('Looking for')}: <strong>{shown.query}</strong> · {want}
            </p>

            {chips.length > 0 && (
              <div className="ai-related" role="group" aria-label={t('Try related searches')}>
                <span className="muted small">{t('Try related searches')}</span>
                <div className="ai-chips">
                  {chips.map((c) => (
                    <button key={c} type="button" onClick={() => setShown(searchFor(c, asked!))}>
                      {c}
                    </button>
                  ))}
                  {shown.query !== asked!.query && (
                    <button type="button" className="chip-back" onClick={() => setShown(asked)}>
                      ← {asked!.query}
                    </button>
                  )}
                </div>
              </div>
            )}

            {full.length > 0 && (
              <section aria-labelledby="ai-exact">
                <h3 id="ai-exact">{t('Matches')}</h3>
                <ResultList hits={full} want={shown} onView={view} />
              </section>
            )}
            {partly.length > 0 && (
              <section aria-labelledby="ai-partly">
                <h3 id="ai-partly">{t('Not enough for your order')}</h3>
                <ResultList hits={partly} want={shown} onView={view} />
              </section>
            )}
            {found.exact.length === 0 && (
              <p className="note" data-testid="ai-no-exact">
                {t('No exact match for {item}.', { item: shown.query })}
              </p>
            )}

            {found.related.length > 0 && (
              <section aria-labelledby="ai-related">
                <h3 id="ai-related">{t('Related items')}</h3>
                <p className="hint">{t('Possible alternatives. These are not the item you asked for, so check before ordering.')}</p>
                <ResultList hits={found.related} want={shown} onView={view} />
              </section>
            )}

            {found.exact.length === 0 && found.related.length === 0 && (
              <div className="stock-ai-none" data-testid="ai-none">
                <p>
                  <strong>{t('No matching stock in this area')}</strong>
                </p>
                <div className="stack-actions">
                  <Link className="btn btn-primary btn-small" to={requestLink} onClick={close}>
                    {t('Request this item')}
                  </Link>
                  <button type="button" className="btn btn-secondary btn-small" onClick={otherAreaNow}>
                    {t('Try another area')}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function ResultList({ hits, want, onView }: { hits: Hit<AssistantListing>[]; want: StockIntent; onView: (r: AssistantListing) => void }) {
  return (
    <ul className="stock-ai-results">
      {hits.map(({ row, enough, otherUnit }) => (
        <li key={row.id} data-testid="ai-result">
          <ItemPhoto listing={row} size="sm" className="ai-result-photo" />
          <strong>{row.name}</strong>
          <span>{shopNameOf(row) || t('Store')}</span>
          <span>
            {formatRupees(Number(row.price_per_unit))} {t('per')} {t(row.unit)} ·{' '}
            {!otherUnit && !enough
              ? t('{n} of {m} available', { n: String(row.quantity_available), m: plural(want.quantity, want.unit || row.unit) })
              : `${plural(Number(row.quantity_available), row.unit)} ${t('available')}`}
          </span>
          {row.pickup_window && (
            <span className="muted small">
              {t('Pickup')}: {row.pickup_window}
            </span>
          )}
          {otherUnit && want.unit && (
            <span className="warn small">{t('Sold by {unit}, not by {asked}.', { unit: t(row.unit), asked: t(want.unit) })}</span>
          )}
          <div className="stack-actions">
            <button type="button" className="btn btn-secondary btn-small" onClick={() => onView(row)}>
              {t('View stock')}
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
