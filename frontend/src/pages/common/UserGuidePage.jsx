import { useState, useMemo, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { Link, useNavigate } from 'react-router';
import {
  LuBookOpen,
  LuSearch,
  LuExternalLink,
  LuArrowRight,
  LuShieldAlert,
  LuLightbulb,
  LuUser,
  LuLogOut,
  LuSun,
  LuMoon,
  LuPrinter,
  LuChevronDown,
  LuChevronUp,
  LuArrowLeft,
  LuCircleCheck,
  LuLayers,
  LuKeyboard,
  LuX,
} from 'react-icons/lu';
import { toggleTheme, logoutUser, setHydratedSession, selectTheme, selectCurrentRoleObj } from '@/store/slices/authSlice';
import { setStoredSession } from '@/services/apiClient';
import { GUIDE_CATEGORIES, GUIDE_ROLES, GUIDE_SECTIONS, GUIDE_FAQS } from '@/data/erpUserGuideData';
import { SHORTCUT_GROUPS } from '@/data/shortcuts';

function GuideScreenshot({ sectionId, title, onZoom }) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  const src = `/guide-screenshots/${sectionId}.png`;
  return (
    <div className="rounded-xl border border-border overflow-hidden bg-surface-alt/40">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-border text-[11px] text-muted">
        <span>Screen Preview — {title}</span>
        <button
          type="button"
          onClick={() => onZoom({ src, title })}
          className="text-accent hover:underline font-medium cursor-pointer"
        >
          Click to zoom
        </button>
      </div>
      <img
        src={src}
        alt={`${title} screenshot`}
        className="w-full max-h-[380px] object-contain cursor-zoom-in bg-surface"
        onClick={() => onZoom({ src, title })}
        onError={() => setHidden(true)}
      />
    </div>
  );
}

export default function UserGuidePage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector((state) => state.auth.currentUser);
  const roleObj = useSelector(selectCurrentRoleObj);
  const theme = useSelector(selectTheme);

  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState(GUIDE_SECTIONS[0].id);
  const [openFaq, setOpenFaq] = useState(0);
  const [zoomImg, setZoomImg] = useState(null);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'User Manual & Flow Guide | Mill ERP';
    return () => {
      document.title = prevTitle;
    };
  }, []);

  useEffect(() => {
    if (user || typeof BroadcastChannel === 'undefined') return undefined;
    const channel = new BroadcastChannel('mill-erp-auth-sync');
    channel.onmessage = (event) => {
      if (event.data?.type !== 'MILL_ERP_SESSION_DATA') return;
      const session = event.data.session;
      if (session?.accessToken && session?.currentUser) {
        setStoredSession(session);
        dispatch(setHydratedSession(session));
      }
    };
    channel.postMessage({ type: 'MILL_ERP_REQUEST_SESSION' });
    return () => channel.close();
  }, [user, dispatch]);

  const filteredSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GUIDE_SECTIONS.filter((sec) => {
      if (category !== 'all' && sec.category !== category) return false;
      if (!q) return true;
      const haystack = [
        sec.title,
        sec.subtitle,
        sec.overview,
        sec.route,
        ...sec.steps.map((s) => `${s.title} ${s.detail}`),
        ...sec.actions.map((a) => `${a.name} ${a.path} ${a.desc}`),
        ...sec.rules,
        ...sec.tips,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [category, query]);

  const filteredFaqs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return GUIDE_FAQS;
    return GUIDE_FAQS.filter((f) => `${f.q} ${f.a}`.toLowerCase().includes(q));
  }, [query]);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const ids = [...filteredSections.map((s) => s.id), 'shortcuts', 'roles', 'faqs'];
    const elements = ids
      .map((id) => document.getElementById(`guide-${id}`))
      .filter(Boolean);
    if (elements.length === 0) return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) {
          setActiveId(visible[0].target.id.replace(/^guide-/, ''));
        }
      },
      { rootMargin: '-88px 0px -65% 0px', threshold: [0, 0.1] },
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [filteredSections]);

  const scrollToSection = (id) => {
    setActiveId(id);
    const el = document.getElementById(`guide-${id}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="min-h-screen bg-page text-main flex flex-col">
      {/* Sticky Top Bar — keeps Profile, Logout, Theme, Search & Print */}
      <header className="sticky top-0 z-40 border-b border-border bg-surface/95 backdrop-blur-md print:hidden">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-alt/60 px-2.5 py-1.5 text-xs font-semibold text-main hover:border-accent transition-colors shrink-0"
              title="Back to Dashboard"
            >
              <LuArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">ERP</span>
            </Link>
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#303B2E] text-[#F3F0E6]">
                <LuBookOpen className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h1 className="text-sm font-bold text-main truncate">Mill ERP — Complete User Manual &amp; Flow Guide</h1>
                <p className="text-[11px] text-muted truncate hidden sm:block">Julfkar Agro Milling Industries Pvt. Ltd.</p>
              </div>
            </div>
          </div>

          {/* Search */}
          <div className="relative hidden md:block flex-1 max-w-sm">
            <LuSearch className="h-3.5 w-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search any flow, page, rule or FAQ..."
              className="w-full h-9 rounded-full border border-border bg-surface-alt/50 pl-9 pr-3 text-xs text-main placeholder:text-muted focus:outline-none focus:border-accent"
            />
          </div>

          {/* Right Controls: Print, Theme, Profile & Logout */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => window.print()}
              className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-full border border-border bg-surface text-xs font-medium text-main hover:bg-surface-alt cursor-pointer transition-colors"
              title="Print Manual"
            >
              <LuPrinter className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Print</span>
            </button>
            <button
              type="button"
              onClick={() => dispatch(toggleTheme())}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface text-main hover:bg-surface-alt cursor-pointer transition-colors"
              title="Toggle Theme"
            >
              {theme === 'dark' ? <LuSun className="h-4 w-4" /> : <LuMoon className="h-4 w-4" />}
            </button>
            {user ? (
              <>
                <button
                  type="button"
                  onClick={() => navigate('/profile')}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full border border-border bg-surface text-xs font-semibold text-main hover:bg-surface-alt cursor-pointer transition-colors"
                  title="Profile & Password"
                >
                  <LuUser className="h-3.5 w-3.5" />
                  <span className="hidden lg:inline max-w-[110px] truncate">{user?.name || 'Profile'}</span>
                  {user?.roleCode && (
                    <span className="hidden xl:inline text-[10px] font-bold px-1.5 py-0.5 rounded bg-surface-alt text-muted">
                      {user.roleCode}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await dispatch(logoutUser());
                    navigate('/login');
                  }}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full border border-danger/40 bg-danger-soft text-xs font-semibold text-danger hover:bg-danger hover:text-white cursor-pointer transition-colors"
                  title="Logout"
                >
                  <LuLogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Logout</span>
                </button>
              </>
            ) : (
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-[#303B2E] text-[#F3F0E6] text-xs font-semibold hover:opacity-90 transition-opacity"
              >
                <LuUser className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </Link>
            )}
          </div>
        </div>
      </header>

      <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 flex flex-col lg:flex-row gap-6 flex-1">
        {/* Sticky Left Table of Contents */}
        <aside className="lg:w-72 shrink-0 print:hidden">
          <div className="lg:sticky lg:top-[76px] lg:h-[calc(100vh-92px)] lg:flex lg:flex-col gap-3 space-y-3 lg:space-y-0">
            <div className="md:hidden relative shrink-0">
              <LuSearch className="h-3.5 w-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search guide..."
                className="w-full h-9 rounded-lg border border-border bg-surface pl-9 pr-3 text-xs text-main placeholder:text-muted focus:outline-none focus:border-accent"
              />
            </div>

            <div className="rounded-2xl border border-border bg-surface p-3 shadow-xs shrink-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted px-2 pb-2">
                Filter by Module
              </p>
              <div className="flex flex-wrap gap-1.5 px-1">
                {GUIDE_CATEGORIES.map((cat) => (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setCategory(cat.key)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
                      category === cat.key
                        ? 'bg-[#303B2E] text-[#F3F0E6]'
                        : 'bg-surface-alt text-muted hover:text-main'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            <nav className="rounded-2xl border border-border bg-surface p-2 shadow-xs lg:flex-1 lg:min-h-0 lg:flex lg:flex-col overflow-hidden">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted px-2.5 py-1.5 shrink-0">
                Contents ({filteredSections.length})
              </p>
              <ul className="space-y-0.5 max-h-[55vh] lg:max-h-none lg:flex-1 lg:min-h-0 overflow-y-auto overscroll-contain pr-1">
                {filteredSections.map((sec, idx) => (
                  <li key={sec.id}>
                    <button
                      type="button"
                      onClick={() => scrollToSection(sec.id)}
                      className={`w-full text-left px-2.5 py-2 rounded-lg text-xs flex items-start gap-2 cursor-pointer transition-colors ${
                        activeId === sec.id
                          ? 'bg-accent/10 text-accent font-semibold'
                          : 'text-main/80 hover:bg-surface-alt'
                      }`}
                    >
                      <span className="text-[10px] font-bold text-muted mt-0.5 shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="leading-snug">{sec.title}</span>
                    </button>
                  </li>
                ))}
                <li>
                  <button
                    type="button"
                    onClick={() => scrollToSection('shortcuts')}
                    className={`w-full text-left px-2.5 py-2 rounded-lg text-xs flex items-center gap-2 cursor-pointer transition-colors ${
                      activeId === 'shortcuts'
                        ? 'bg-accent/10 text-accent font-semibold'
                        : 'text-main/80 hover:bg-surface-alt'
                    }`}
                  >
                    <LuKeyboard className="h-3.5 w-3.5 text-muted shrink-0" />
                    <span>Keyboard Shortcuts</span>
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => scrollToSection('roles')}
                    className={`w-full text-left px-2.5 py-2 rounded-lg text-xs flex items-center gap-2 cursor-pointer transition-colors ${
                      activeId === 'roles'
                        ? 'bg-accent/10 text-accent font-semibold'
                        : 'text-main/80 hover:bg-surface-alt'
                    }`}
                  >
                    <LuLayers className="h-3.5 w-3.5 text-muted shrink-0" />
                    <span>Roles &amp; Access Matrix</span>
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => scrollToSection('faqs')}
                    className={`w-full text-left px-2.5 py-2 rounded-lg text-xs flex items-center gap-2 cursor-pointer transition-colors ${
                      activeId === 'faqs'
                        ? 'bg-accent/10 text-accent font-semibold'
                        : 'text-main/80 hover:bg-surface-alt'
                    }`}
                  >
                    <LuCircleCheck className="h-3.5 w-3.5 text-muted shrink-0" />
                    <span>Common Questions (FAQ)</span>
                  </button>
                </li>
              </ul>
            </nav>
          </div>
        </aside>

        {/* Main Guide Content */}
        <main className="flex-1 min-w-0 space-y-6">
          {/* Welcome Banner */}
          <section className="rounded-2xl border border-border bg-[#303B2E] text-[#F3F0E6] p-6 shadow-sm">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-[#D5C9A3]">
              Interactive Operations Manual • {user ? `Signed in as ${roleObj?.name || user.roleCode}` : 'No Login Required'}
            </p>
            <h2 className="text-xl sm:text-2xl font-bold mt-1">
              Every Feature &amp; Step-by-Step Working Flow of Mill ERP
            </h2>
            <p className="text-xs sm:text-sm text-[#E5E2D9]/90 mt-2 max-w-3xl leading-relaxed">
              This live manual opens in its own tab so you can keep it side-by-side while working in the ERP.
              Use the search bar or module filters on the left to jump directly to <strong>Purchases</strong>,{' '}
              <strong>Purchase Returns</strong>, <strong>Store &amp; Milling</strong>, <strong>Sales &amp; GST</strong>,{' '}
              <strong>Sales Returns</strong>, <strong>Payments</strong>, <strong>Expenses</strong>, or{' '}
              <strong>Full Accounts Reports</strong>.
            </p>
          </section>

          {/* Guide Sections */}
          {filteredSections.length === 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-10 text-center text-sm text-muted">
              No guide sections matched &ldquo;{query}&rdquo;. Try another keyword or click <strong>All Flows</strong>.
            </div>
          ) : (
            filteredSections.map((sec, sIdx) => (
              <section
                key={sec.id}
                id={`guide-${sec.id}`}
                className="scroll-mt-20 rounded-2xl border border-border bg-surface p-5 sm:p-6 shadow-xs space-y-5"
              >
                {/* Section Header */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center rounded-md bg-accent/10 text-accent px-2 py-0.5 text-[11px] font-bold">
                        Section {sIdx + 1}
                      </span>
                      {sec.roles.map((rc) => (
                        <span
                          key={rc}
                          className="inline-flex items-center rounded-full border border-border bg-surface-alt px-2 py-0.5 text-[10px] font-bold text-muted"
                        >
                          {rc}
                        </span>
                      ))}
                    </div>
                    <h3 className="text-lg font-bold text-main">{sec.title}</h3>
                    <p className="text-xs text-muted">{sec.subtitle}</p>
                  </div>
                  <Link
                    to={sec.route}
                    className="print:hidden inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 transition-opacity shrink-0"
                  >
                    <span>Open Page</span>
                    <LuExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </div>

                {/* Overview */}
                <p className="text-xs sm:text-sm text-main/90 leading-relaxed">{sec.overview}</p>

                {/* Visual Step-by-Step Working Flow */}
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted mb-2.5">
                    Working Flow (Step by Step)
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {sec.steps.map((step, idx) => (
                      <div
                        key={step.title}
                        className="relative rounded-xl border border-border bg-surface-alt/35 p-3.5 flex flex-col gap-1.5"
                      >
                        <div className="flex items-center gap-2">
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#303B2E] text-[#F3F0E6] text-[11px] font-bold">
                            {idx + 1}
                          </span>
                          <p className="text-xs font-bold text-main leading-tight">{step.title}</p>
                          {idx < sec.steps.length - 1 && (
                            <LuArrowRight className="h-3.5 w-3.5 text-muted ml-auto hidden xl:block" />
                          )}
                        </div>
                        <p className="text-[11.5px] text-muted leading-relaxed pl-8">{step.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Optional Real Screenshot Preview */}
                <GuideScreenshot sectionId={sec.id} title={sec.title} onZoom={setZoomImg} />

                {/* Pages & Actions Grid */}
                {sec.actions?.length > 0 && (
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-muted mb-2">
                      Pages &amp; Key Actions
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {sec.actions.map((act) => (
                        <Link
                          key={act.path}
                          to={act.path}
                          className="group rounded-xl border border-border bg-surface px-3.5 py-2.5 hover:border-accent transition-colors flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-main group-hover:text-accent transition-colors">
                              {act.name}
                            </p>
                            <p className="text-[11px] text-muted mt-0.5">{act.desc}</p>
                            <code className="inline-block mt-1 text-[10px] text-muted/80 font-mono">
                              {act.path}
                            </code>
                          </div>
                          <LuExternalLink className="h-3.5 w-3.5 text-muted group-hover:text-accent shrink-0 mt-0.5" />
                        </Link>
                      ))}
                    </div>
                  </div>
                )}

                {/* Rules & Tips */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  {sec.rules?.length > 0 && (
                    <div className="rounded-xl border border-danger/30 bg-danger-soft/50 p-3.5 space-y-1.5">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-danger flex items-center gap-1.5">
                        <LuShieldAlert className="h-3.5 w-3.5" />
                        Important Rules &amp; Safety Guards
                      </p>
                      <ul className="space-y-1 text-[11.5px] text-main/90 list-disc pl-4">
                        {sec.rules.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {sec.tips?.length > 0 && (
                    <div className="rounded-xl border border-accent/30 bg-accent/5 p-3.5 space-y-1.5">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-accent flex items-center gap-1.5">
                        <LuLightbulb className="h-3.5 w-3.5" />
                        Helpful Tips
                      </p>
                      <ul className="space-y-1 text-[11.5px] text-main/90 list-disc pl-4">
                        {sec.tips.map((t) => (
                          <li key={t}>{t}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </section>
            ))
          )}

          {/* Keyboard Shortcuts Reference */}
          <section id="guide-shortcuts" className="scroll-mt-20 rounded-2xl border border-border bg-surface p-5 sm:p-6 shadow-xs space-y-4">
            <div>
              <h3 className="text-lg font-bold text-main flex items-center gap-2">
                <LuKeyboard className="h-5 w-5 text-accent" />
                Keyboard Shortcuts (TallyPrime Style)
              </h3>
              <p className="text-xs text-muted mt-1">
                Press these keys anywhere inside Mill ERP, or click the keyboard icon in the Topbar to open the right-side quick launcher.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {SHORTCUT_GROUPS.map((group) => (
                <div key={group.title} className="rounded-xl border border-border bg-surface-alt/35 p-3.5 space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
                    {group.title}
                  </p>
                  <div className="space-y-1.5">
                    {group.items.map((item) => (
                      <div
                        key={`${group.title}-${item.label}`}
                        className="flex items-center justify-between gap-2 text-xs py-1 border-b last:border-b-0 border-border/50"
                      >
                        <span className="text-main">{item.label}</span>
                        <span className="flex items-center gap-1 shrink-0">
                          {item.keys.map((k, idx) => (
                            <span key={k} className="inline-flex items-center gap-1">
                              {idx > 0 && <span className="text-[10px] text-muted">+</span>}
                              <kbd className="inline-flex min-w-[24px] items-center justify-center rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] font-bold font-mono text-main shadow-2xs">
                                {k}
                              </kbd>
                            </span>
                          ))}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Roles Matrix */}
          <section id="guide-roles" className="scroll-mt-20 rounded-2xl border border-border bg-surface p-5 sm:p-6 shadow-xs space-y-3">
            <h3 className="text-lg font-bold text-main">Roles &amp; Access Matrix</h3>
            <p className="text-xs text-muted">
              Every action in Mill ERP is controlled by role permissions. Contact your Owner / Super Admin (OW) to update access.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border text-left text-muted">
                    <th className="py-2 pr-3 font-bold">Code</th>
                    <th className="py-2 pr-3 font-bold">Role Name</th>
                    <th className="py-2 font-bold">What This Role Can Do</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {GUIDE_ROLES.map((r) => (
                    <tr key={r.code}>
                      <td className="py-2.5 pr-3 font-bold text-accent whitespace-nowrap">{r.code}</td>
                      <td className="py-2.5 pr-3 font-semibold text-main whitespace-nowrap">{r.name}</td>
                      <td className="py-2.5 text-muted">{r.access}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* FAQ Accordion */}
          <section id="guide-faqs" className="scroll-mt-20 rounded-2xl border border-border bg-surface p-5 sm:p-6 shadow-xs space-y-3">
            <h3 className="text-lg font-bold text-main">Common Questions &amp; Troubleshooting</h3>
            <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
              {filteredFaqs.map((faq, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={faq.q} className="bg-surface">
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                      className="w-full px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-surface-alt/60 cursor-pointer transition-colors"
                    >
                      <span className="text-xs sm:text-sm font-semibold text-main">{faq.q}</span>
                      {isOpen ? (
                        <LuChevronUp className="h-4 w-4 text-muted shrink-0" />
                      ) : (
                        <LuChevronDown className="h-4 w-4 text-muted shrink-0" />
                      )}
                    </button>
                    {isOpen && (
                      <div className="px-4 pb-3.5 text-xs text-muted leading-relaxed border-t border-border/50 pt-2.5 bg-surface-alt/25">
                        {faq.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </main>
      </div>

      {/* Lightbox Modal for Zoomed Screenshots */}
      {zoomImg && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setZoomImg(null)}
        >
          <div className="relative max-w-5xl w-full bg-surface rounded-2xl overflow-hidden shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-border">
              <p className="text-xs font-bold text-main">{zoomImg.title}</p>
              <button
                type="button"
                onClick={() => setZoomImg(null)}
                className="p-1 rounded hover:bg-surface-alt text-muted cursor-pointer"
              >
                <LuX className="h-4 w-4" />
              </button>
            </div>
            <img src={zoomImg.src} alt={zoomImg.title} className="w-full max-h-[80vh] object-contain bg-page" />
          </div>
        </div>
      )}
    </div>
  );
}
