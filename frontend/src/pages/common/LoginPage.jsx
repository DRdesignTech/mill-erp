import { useState, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, useLocation, useSearchParams } from 'react-router';
import {
  loginUser,
  forgotPasswordThunk,
  verifyResetOtpThunk,
  resetPasswordThunk,
  clearAuthError,
  toggleTheme,
  selectTheme,
} from '@/store/slices/authSlice';
import { ROLES } from '@/utils/constants';
import { pushToast } from '@/store/actions';
import millHarvestHero from '@/assets/mill-harvest-hero.jpg';

function ButtonSpinner() {
  return (
    <span className="relative inline-flex h-[18px] w-[18px] items-center justify-center shrink-0" aria-hidden="true">
      <svg className="h-[18px] w-[18px] animate-spin" viewBox="0 0 24 24" fill="none">
        <circle
          cx="12"
          cy="12"
          r="9"
          stroke="currentColor"
          strokeWidth="2.5"
          className="opacity-25"
        />
        <path
          d="M21 12a9 9 0 0 0-9-9"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

export default function LoginPage({ initialView = 'login' }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const urlToken = searchParams.get('token') || '';

  const {
    currentUser,
    loading,
    forgotLoading,
    resetLoading,
    error,
    errorFields,
  } = useSelector((state) => state.auth);
  const isDark = useSelector(selectTheme) === 'dark';

  const [view, setView] = useState(initialView); // 'login' | 'forgot' | 'otp' | 'reset'
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [formErr, setFormErr] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // Forgot -> Verify OTP -> Reset Password state (inline on LoginPage)
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetSentMsg, setResetSentMsg] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [resetToken, setResetToken] = useState(urlToken);
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);

  useEffect(() => {
    if (currentUser) {
      const role = ROLES.find((r) => r.code === currentUser.roleCode);
      navigate(role?.landing || '/dashboard', { replace: true });
    }
  }, [currentUser, navigate]);

  useEffect(() => () => dispatch(clearAuthError()), [dispatch]);

  const setTheme = (mode) => {
    if ((mode === 'dark') !== isDark) {
      dispatch(toggleTheme());
    }
  };

  const getFieldError = (fieldName) => {
    if (!Array.isArray(errorFields) || errorFields.length === 0) return '';
    const match = errorFields.find((f) => f.field === fieldName);
    return match?.message || '';
  };

  const switchView = (nextView, options = {}) => {
    dispatch(clearAuthError());
    setFormErr('');
    if (!options.keepStatus) {
      setStatusMsg('');
    }
    if (nextView === 'forgot') {
      setForgotEmail(identifier.includes('@') ? identifier.trim() : '');
      setResetSentMsg('');
    }
    if (nextView === 'otp') {
      setResetOtp('');
    }
    if (nextView === 'reset') {
      if (!options.keepToken) {
        setResetToken(urlToken);
      }
      setNewPass('');
      setConfirmPass('');
      setShowNewPass(false);
      setShowConfirmPass(false);
    }
    setView(nextView);
    if (nextView === 'login' && location.pathname !== '/login') {
      navigate('/login', { replace: true });
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    dispatch(clearAuthError());
    setFormErr('');
    setStatusMsg('');

    const trimmedId = identifier.trim();
    if (!trimmedId || !password) {
      setFormErr('Please enter both email / user code and password.');
      return;
    }

    try {
      const res = await dispatch(loginUser({ identifier: trimmedId, password })).unwrap();
      dispatch(pushToast({ type: 'success', message: `Welcome back, ${res.user.name}` }));
      navigate(res.role.landing, { replace: true });
    } catch {
      // Backend error is stored in Redux state.auth.error & state.auth.errorFields
    }
  };

  const handleForgotSubmit = async (e) => {
    e.preventDefault();
    dispatch(clearAuthError());
    setFormErr('');
    const trimmedEmail = forgotEmail.trim();
    if (!trimmedEmail) {
      setFormErr('Please enter your registered email address.');
      return;
    }

    try {
      const res = await dispatch(forgotPasswordThunk({ email: trimmedEmail })).unwrap();
      const msg = res?.message || 'Password reset OTP has been sent to your email.';
      setResetSentMsg(msg);
      setStatusMsg(msg);
      switchView('otp', { keepStatus: true });
    } catch {
      // Backend error is stored in Redux state.auth.error & state.auth.errorFields
    }
  };

  const handleVerifyOtpSubmit = async (e) => {
    e.preventDefault();
    dispatch(clearAuthError());
    setFormErr('');
    setStatusMsg('');

    const trimmedEmail = forgotEmail.trim();
    const trimmedOtp = resetOtp.trim();
    if (!trimmedEmail) {
      setFormErr('Please enter your registered email address.');
      return;
    }
    if (!/^\d{6}$/.test(trimmedOtp)) {
      setFormErr('OTP must be a 6-digit code.');
      return;
    }

    try {
      const res = await dispatch(
        verifyResetOtpThunk({ email: trimmedEmail, otp: trimmedOtp }),
      ).unwrap();
      if (res?.resetToken) {
        setResetToken(res.resetToken);
      }
      setStatusMsg('OTP verified. Please set your new password.');
      switchView('reset', { keepStatus: true, keepToken: true });
    } catch {
      // Backend error is stored in Redux state.auth.error & state.auth.errorFields
    }
  };

  const handleResetSubmit = async (e) => {
    e.preventDefault();
    dispatch(clearAuthError());
    setFormErr('');

    if (!resetToken.trim()) {
      setFormErr('Reset token is missing. Please verify your OTP first.');
      return;
    }
    if (newPass.length < 8) {
      setFormErr('Password must be at least 8 characters long.');
      return;
    }
    if (newPass !== confirmPass) {
      setFormErr('Passwords do not match.');
      return;
    }

    try {
      await dispatch(
        resetPasswordThunk({ token: resetToken.trim(), newPassword: newPass }),
      ).unwrap();

      const msg = 'Password updated successfully. Please sign in with your new password.';
      dispatch(pushToast({ type: 'success', message: msg }));
      if (forgotEmail.trim()) {
        setIdentifier(forgotEmail.trim());
      }
      setPassword('');
      setStatusMsg(msg);
      switchView('login', { keepStatus: true });
    } catch {
      // Backend error is stored in Redux state.auth.error & state.auth.errorFields
    }
  };

  const activeError = formErr || error;
  const inputCls =
    "w-full pl-10 pr-4 py-2 rounded-[18px] bg-white/75 dark:bg-[#101A15]/70 border border-white/80 dark:border-white/25 text-[14px] leading-[20px] text-[#0F1B16] dark:text-white placeholder:text-[#3A4640] dark:placeholder:text-[#C1C8C3] focus:outline-none focus:border-[#C88A2B] dark:focus:border-[#AECEBE] focus:ring-2 focus:ring-[#C88A2B]/25 dark:focus:ring-[#AECEBE]/25 transition-colors duration-150 ease-out";
  const btnBaseCls =
    "w-full inline-flex items-center justify-center gap-2 px-6 py-2 rounded-[12px] font-['Instrument_Sans',sans-serif] text-[14px] leading-[20px] tracking-[0.1px] font-semibold transition-colors duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.99] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed";
  const primaryBtnCls = `${btnBaseCls} bg-[#07241A] dark:bg-[#AECEBE] text-white dark:text-[#1A362B] hover:bg-[#1E3A2F] dark:hover:bg-[#BDC9C2] focus-visible:outline-[#07241A] dark:focus-visible:outline-[#AECEBE]`;

  const headingText =
    view === 'forgot'
      ? 'Forgot Password'
      : view === 'otp'
        ? 'Verify OTP'
        : view === 'reset'
          ? 'Reset Password'
          : 'Welcome Back';
  const subtitleText =
    view === 'forgot'
      ? 'Enter your registered email to receive a 6-digit OTP'
      : view === 'otp'
        ? 'Enter the 6-digit OTP sent to your email'
        : view === 'reset'
          ? 'Choose a new password for your account'
          : 'Sign in to manage your mill operations';

  return (
    <main className="relative isolate min-h-[100dvh] lg:h-[100dvh] lg:overflow-hidden grid grid-cols-1 lg:grid-cols-12 bg-[#FAF9F7] dark:bg-[#121413] text-[#1A1C1B] dark:text-[#E3E2E0] font-['Instrument_Sans',sans-serif] antialiased transition-colors duration-[250ms] ease-[cubic-bezier(0.2,0,0,1)]">
      <video
        src="https://res.cloudinary.com/vdxzjkul/video/upload/v1796989304/Generated_Video_December_11_2026_-_5_05PM.mp4"
        poster={millHarvestHero}
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
        aria-hidden="true"
        className="absolute inset-0 z-0 h-full w-full scale-[1.05] object-cover object-center"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 z-[1] bg-[#061B14]/35 pointer-events-none"
      />
      {/* Left Editorial Showcase Panel */}
      <section className="relative z-10 lg:col-span-6 min-h-[260px] lg:min-h-0 lg:h-full overflow-hidden flex flex-col justify-between p-6 lg:p-7 bg-transparent">
        {/* Brand Lockup */}
        <header className="relative z-20 flex items-center gap-4">
          <div className="w-11 h-11 rounded-full bg-[#1E3A2F] border border-[#C88A2B]/50 flex items-center justify-center shrink-0 shadow-sm">
            <span className="material-symbols-outlined text-[22px] text-[#C88A2B]" aria-hidden="true">
              grass
            </span>
          </div>
          <div className="flex flex-col">
            <span className="font-['Mulish',sans-serif] text-[16px] leading-[22px] font-semibold text-white">
              Julfkar Rice &amp; Pulses Mill ERP
            </span>
            <span className="font-['Instrument_Sans',sans-serif] text-[12px] leading-[16px] tracking-[0.1px] text-[#E2F1E9]">
              Procurement, Milling, Inventory, Sales &amp; Accounting
            </span>
          </div>
        </header>

        {/* Bottom Editorial Context & Copyright */}
        <footer className="relative z-20 hidden lg:flex flex-col gap-3 max-w-lg">
          <p className="font-['Mulish',sans-serif] text-[18px] leading-[24px] tracking-[-0.15px] font-bold text-white text-balance">
            Unified grain operations from paddy procurement to final dispatch.
          </p>
          <p className="font-['Instrument_Sans',sans-serif] text-[12px] leading-[16px] tracking-[0.1px] text-[#E2F1E9]">
            © 2026 Julfkar Rice &amp; Pulses Mill ERP. All rights reserved.
          </p>
        </footer>
      </section>

      {/* Right Workspace Form Panel */}
      <section className="relative z-10 lg:col-span-6 lg:h-full lg:min-h-0 lg:overflow-y-auto scrollbar-transparent flex flex-col justify-between p-5 lg:py-5 lg:px-8 bg-transparent">
        {/* Top Utility Bar: Theme Switcher */}
        <div className="flex items-center justify-end">
          <div
            className="inline-flex items-center p-1 rounded-full bg-[#EEEEEB] dark:bg-[#1E201F] border border-[#C1C8C3] dark:border-[#424844]"
            role="group"
            aria-label="Color theme"
          >
            <button
              type="button"
              aria-label="Light mode"
              aria-pressed={!isDark}
              onClick={() => setTheme('light')}
              className={`inline-flex items-center justify-center w-8 h-8 rounded-full transition-colors duration-150 ease-out cursor-pointer ${
                !isDark
                  ? 'bg-[#07241A] text-white'
                  : 'text-[#424844] dark:text-[#C1C8C3] hover:text-[#1A1C1B] dark:hover:text-[#E3E2E0]'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                light_mode
              </span>
            </button>
            <button
              type="button"
              aria-label="Dark mode"
              aria-pressed={isDark}
              onClick={() => setTheme('dark')}
              className={`inline-flex items-center justify-center w-8 h-8 rounded-full transition-colors duration-150 ease-out cursor-pointer ${
                isDark
                  ? 'bg-[#AECEBE] text-[#1A362B]'
                  : 'text-[#424844] dark:text-[#C1C8C3] hover:text-[#1A1C1B] dark:hover:text-[#E3E2E0]'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                dark_mode
              </span>
            </button>
          </div>
        </div>

        {/* Centered Auth Form */}
        <div
          className="w-full max-w-xl min-h-[430px] mx-auto my-4 lg:my-auto flex flex-col justify-center gap-4 rounded-[28px] border border-white/55 p-7 shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_8px_32px_rgba(0,0,0,0.16),0_24px_64px_rgba(7,36,26,0.18)] sm:p-9 lg:p-10 dark:border-white/20 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_8px_32px_rgba(0,0,0,0.18),0_24px_64px_rgba(0,0,0,0.3)]"
          style={{
            background: isDark
              ? 'linear-gradient(135deg, rgba(16,35,27,0.62) 0%, rgba(12,24,19,0.52) 100%)'
              : 'linear-gradient(135deg, rgba(255,255,255,0.64) 0%, rgba(255,255,255,0.48) 100%)',
            backdropFilter: 'blur(28px) saturate(160%)',
            WebkitBackdropFilter: 'blur(28px) saturate(160%)',
          }}
        >
          <div className="flex items-center gap-3" aria-hidden="true">
            <span className="h-px flex-1 bg-gradient-to-r from-transparent via-[#C88A2B]/80 to-[#C88A2B]" />
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-[#C88A2B]/80 bg-[#07241A]/75 text-[#E4A83B] shadow-[0_0_24px_rgba(200,138,43,0.22)]">
              <span className="material-symbols-outlined text-[26px]" aria-hidden="true">grass</span>
            </span>
            <span className="h-px flex-1 bg-gradient-to-l from-transparent via-[#C88A2B]/80 to-[#C88A2B]" />
          </div>
          {/* Heading */}
          <div className="flex flex-col items-center gap-1 text-center">
            <h1 className="font-['Mulish',sans-serif] text-[28px] leading-[34px] tracking-[-0.25px] lg:text-[32px] lg:leading-[38px] lg:tracking-[-0.35px] font-bold text-[#07241A] dark:text-white">
              {headingText}
            </h1>
            <p className="font-['Instrument_Sans',sans-serif] text-[14px] leading-[20px] font-medium text-[#2F473C] dark:text-[#D5DDD8] text-pretty">
              {subtitleText}
            </p>
          </div>

          {/* Inline Error or Status Banner */}
          {activeError ? (
            <div
              className="flex items-center gap-2 px-3.5 py-2 rounded-[12px] bg-[#FFDAD6] dark:bg-[#93000A] text-[#93000A] dark:text-[#FFDAD6] border border-[#BA1A1A]/30 dark:border-[#FFB4AB]/30"
              role="alert"
            >
              <span className="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">
                error
              </span>
              <span className="font-['Instrument_Sans',sans-serif] text-[12px] leading-[16px] tracking-[0.1px]">
                {activeError}
              </span>
            </div>
          ) : statusMsg ? (
            <div
              className="flex items-center gap-2 px-3.5 py-2 rounded-[12px] bg-[#D6E3DB] dark:bg-[#434E48] text-[#1E2B24] dark:text-[#D9E5DE] border border-[#C1C8C3] dark:border-[#424844]"
              role="status"
            >
              <span className="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">
                check_circle
              </span>
              <span className="font-['Instrument_Sans',sans-serif] text-[12px] leading-[16px] tracking-[0.1px]">
                {statusMsg}
              </span>
            </div>
          ) : null}

          {view === 'forgot' ? (
            <div className="flex flex-col gap-3">
              {resetSentMsg ? (
                <div className="flex flex-col gap-3">
                  <div
                    className="flex items-start gap-2 px-3.5 py-2.5 rounded-[12px] bg-[#D6E3DB] dark:bg-[#434E48] text-[#1E2B24] dark:text-[#D9E5DE] border border-[#C1C8C3] dark:border-[#424844]"
                    role="status"
                  >
                    <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5" aria-hidden="true">
                      check_circle
                    </span>
                    <span className="font-['Instrument_Sans',sans-serif] text-[12px] leading-[17px] tracking-[0.1px]">
                      {resetSentMsg}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => switchView('reset')}
                    className={primaryBtnCls}
                  >
                    <span>Continue to Reset Password</span>
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      arrow_forward
                    </span>
                  </button>
                </div>
              ) : (
                <form onSubmit={handleForgotSubmit} className="flex flex-col gap-3">
                  <label htmlFor="forgot-email-input" className="flex flex-col gap-1 w-full">
                    <span className="font-['Instrument_Sans',sans-serif] text-[12px] leading-[16px] tracking-[0.2px] font-semibold text-[#1A1C1B] dark:text-[#E3E2E0]">
                      Registered Email <span className="text-[#BA1A1A] dark:text-[#FFB4AB]">*</span>
                    </span>
                    <div className="relative flex items-center">
                      <span
                        aria-hidden="true"
                        className="material-symbols-outlined text-[20px] font-semibold text-[#07241A] dark:text-white absolute left-3.5 pointer-events-none"
                      >
                        mail
                      </span>
                      <input
                        id="forgot-email-input"
                        type="email"
                        value={forgotEmail}
                        onChange={(e) => setForgotEmail(e.target.value)}
                        placeholder="Enter your registered email"
                        inputMode="email"
                        autoComplete="email"
                        required
                        className={inputCls}
                      />
                    </div>
                    {getFieldError('email') && (
                      <span className="text-[11px] text-[#BA1A1A] dark:text-[#FFB4AB]">
                        {getFieldError('email')}
                      </span>
                    )}
                  </label>

                  <button
                    type="submit"
                    disabled={forgotLoading}
                    className={primaryBtnCls}
                  >
                    {forgotLoading ? (
                      <ButtonSpinner />
                    ) : (
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        mail
                      </span>
                    )}
                    <span>{forgotLoading ? 'Sending...' : 'Send Reset Instructions'}</span>
                  </button>
                </form>
              )}

              <div className="pt-3 border-t border-[#C1C8C3] dark:border-[#424844] flex justify-center">
                <button
                  type="button"
                  onClick={() => switchView('login')}
                  className="inline-flex items-center gap-1.5 font-['Instrument_Sans',sans-serif] text-[12px] leading-[16px] tracking-[0.2px] font-semibold text-[#07241A] dark:text-[#AECEBE] hover:underline cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    arrow_back
                  </span>
                  <span>Back to Login</span>
                </button>
              </div>
            </div>
          ) : view === 'otp' ? (
            <div className="flex flex-col gap-3">
              <form onSubmit={handleVerifyOtpSubmit} className="flex flex-col gap-2.5">
                <label htmlFor="otp-email-input" className="flex flex-col gap-1 w-full">
                  <span className="font-['Instrument_Sans',sans-serif] text-[12px] leading-[16px] tracking-[0.2px] font-semibold text-[#1A1C1B] dark:text-[#E3E2E0]">
                    Registered Email <span className="text-[#BA1A1A] dark:text-[#FFB4AB]">*</span>
                  </span>
                  <div className="relative flex items-center">
                    <span
                      aria-hidden="true"
                      className="material-symbols-outlined text-[20px] font-semibold text-[#07241A] dark:text-white absolute left-3.5 pointer-events-none"
                    >
                      mail
                    </span>
                    <input
                      id="otp-email-input"
                      type="email"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder="Enter your registered email"
                      inputMode="email"
                      autoComplete="email"
                      required
                      className={inputCls}
                    />
                  </div>
                  {getFieldError('email') && (
                    <span className="text-[11px] text-[#BA1A1A] dark:text-[#FFB4AB]">
                      {getFieldError('email')}
                    </span>
                  )}
                </label>

                <label htmlFor="reset-otp-input" className="flex flex-col gap-1 w-full">
                  <span className="font-['Instrument_Sans',sans-serif] text-[12px] leading-[16px] tracking-[0.2px] font-semibold text-[#1A1C1B] dark:text-[#E3E2E0]">
                    6-Digit OTP <span className="text-[#BA1A1A] dark:text-[#FFB4AB]">*</span>
                  </span>
                  <div className="relative flex items-center">
                    <span
                      aria-hidden="true"
                      className="material-symbols-outlined text-[20px] font-semibold text-[#07241A] dark:text-white absolute left-3.5 pointer-events-none"
                    >
                      pin
                    </span>
                    <input
                      id="reset-otp-input"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={resetOtp}
                      onChange={(e) => setResetOtp(e.target.value.replace(/\D/g, ''))}
                      placeholder="Enter 6-digit OTP"
                      required
                      className={inputCls}
                    />
                  </div>
                  {getFieldError('otp') && (
                    <span className="text-[11px] text-[#BA1A1A] dark:text-[#FFB4AB]">
                      {getFieldError('otp')}
                    </span>
                  )}
                </label>

                <button
                  type="submit"
                  disabled={resetLoading}
                  className={`${primaryBtnCls} mt-1`}
                >
                  {resetLoading ? (
                    <ButtonSpinner />
                  ) : (
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      verified_user
                    </span>
                  )}
                  <span>{resetLoading ? 'Verifying...' : 'Verify OTP'}</span>
                </button>
              </form>

              <div className="pt-3 border-t border-[#C1C8C3] dark:border-[#424844] flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => switchView('forgot')}
                  className="inline-flex items-center gap-1 font-['Instrument_Sans',sans-serif] text-[12px] leading-[16px] tracking-[0.2px] font-semibold text-[#07241A] dark:text-[#AECEBE] hover:underline cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    arrow_back
                  </span>
                  <span>Resend / Change Email</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchView('login')}
                  className="font-['Instrument_Sans',sans-serif] text-[12px] leading-[16px] tracking-[0.2px] font-semibold text-[#424844] dark:text-[#C1C8C3] hover:underline cursor-pointer"
                >
                  Back to Login
                </button>
              </div>
            </div>
          ) : view === 'reset' ? (
            <div className="flex flex-col gap-3">
              <form onSubmit={handleResetSubmit} className="flex flex-col gap-2.5">
                {!resetToken && (
                  <label htmlFor="reset-token-input" className="flex flex-col gap-1 w-full">
                    <span className="font-['Instrument_Sans',sans-serif] text-[12px] leading-[16px] tracking-[0.2px] font-semibold text-[#1A1C1B] dark:text-[#E3E2E0]">
                      Reset Token <span className="text-[#BA1A1A] dark:text-[#FFB4AB]">*</span>
                    </span>
                    <div className="relative flex items-center">
                      <span
                        aria-hidden="true"
                        className="material-symbols-outlined text-[20px] font-semibold text-[#07241A] dark:text-white absolute left-3.5 pointer-events-none"
                      >
                        verified_user
                      </span>
                      <input
                        id="reset-token-input"
                        type="text"
                        value={resetToken}
                        onChange={(e) => setResetToken(e.target.value)}
                        placeholder="Enter reset token"
                        required
                        className={inputCls}
                      />
                    </div>
                    {getFieldError('token') && (
                      <span className="text-[11px] text-[#BA1A1A] dark:text-[#FFB4AB]">
                        {getFieldError('token')}
                      </span>
                    )}
                  </label>
                )}

                <div className="flex flex-col gap-1 w-full">
                  <label
                    htmlFor="new-password-input"
                    className="font-['Instrument_Sans',sans-serif] text-[12px] leading-[16px] tracking-[0.2px] font-semibold text-[#1A1C1B] dark:text-[#E3E2E0]"
                  >
                    New Password <span className="text-[#BA1A1A] dark:text-[#FFB4AB]">*</span>
                  </label>
                  <div className="relative flex items-center">
                    <span
                      aria-hidden="true"
                      className="material-symbols-outlined text-[20px] font-semibold text-[#07241A] dark:text-white absolute left-3.5 pointer-events-none"
                    >
                      lock
                    </span>
                    <input
                      id="new-password-input"
                      type={showNewPass ? 'text' : 'password'}
                      value={newPass}
                      onChange={(e) => setNewPass(e.target.value)}
                      placeholder="Minimum 8 characters"
                      autoComplete="new-password"
                      required
                      className={`${inputCls} pr-11`}
                    />
                    <button
                      type="button"
                      aria-label={showNewPass ? 'Hide password' : 'Show password'}
                      onClick={() => setShowNewPass((prev) => !prev)}
                      className="absolute right-2 inline-flex items-center justify-center w-8 h-8 rounded-full text-[#424844] dark:text-[#C1C8C3] hover:bg-[#EEEEEB] dark:hover:bg-[#1E201F] transition-colors duration-150 ease-out cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        {showNewPass ? 'visibility_off' : 'visibility'}
                      </span>
                    </button>
                  </div>
                  {(getFieldError('newPassword') || getFieldError('password')) && (
                    <span className="text-[11px] text-[#BA1A1A] dark:text-[#FFB4AB]">
                      {getFieldError('newPassword') || getFieldError('password')}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-1 w-full">
                  <label
                    htmlFor="confirm-password-input"
                    className="font-['Instrument_Sans',sans-serif] text-[12px] leading-[16px] tracking-[0.2px] font-semibold text-[#1A1C1B] dark:text-[#E3E2E0]"
                  >
                    Confirm Password <span className="text-[#BA1A1A] dark:text-[#FFB4AB]">*</span>
                  </label>
                  <div className="relative flex items-center">
                    <span
                      aria-hidden="true"
                      className="material-symbols-outlined text-[20px] font-semibold text-[#07241A] dark:text-white absolute left-3.5 pointer-events-none"
                    >
                      lock
                    </span>
                    <input
                      id="confirm-password-input"
                      type={showConfirmPass ? 'text' : 'password'}
                      value={confirmPass}
                      onChange={(e) => setConfirmPass(e.target.value)}
                      placeholder="Confirm new password"
                      autoComplete="new-password"
                      required
                      className={`${inputCls} pr-11`}
                    />
                    <button
                      type="button"
                      aria-label={showConfirmPass ? 'Hide password' : 'Show password'}
                      onClick={() => setShowConfirmPass((prev) => !prev)}
                      className="absolute right-2 inline-flex items-center justify-center w-8 h-8 rounded-full text-[#424844] dark:text-[#C1C8C3] hover:bg-[#EEEEEB] dark:hover:bg-[#1E201F] transition-colors duration-150 ease-out cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        {showConfirmPass ? 'visibility_off' : 'visibility'}
                      </span>
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={resetLoading}
                  className={`${primaryBtnCls} mt-1`}
                >
                  {resetLoading ? (
                    <ButtonSpinner />
                  ) : (
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      key
                    </span>
                  )}
                  <span>{resetLoading ? 'Updating...' : 'Update Password'}</span>
                </button>
              </form>

              <div className="pt-3 border-t border-[#C1C8C3] dark:border-[#424844] flex justify-center">
                <button
                  type="button"
                  onClick={() => switchView('login')}
                  className="inline-flex items-center gap-1.5 font-['Instrument_Sans',sans-serif] text-[12px] leading-[16px] tracking-[0.2px] font-semibold text-[#07241A] dark:text-[#AECEBE] hover:underline cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    arrow_back
                  </span>
                  <span>Back to Login</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
              {/* Email or User Code Field */}
              <label htmlFor="identifier-input" className="flex flex-col gap-1 w-full">
                <span className="font-['Instrument_Sans',sans-serif] text-[12px] leading-[16px] tracking-[0.2px] font-semibold text-[#1A1C1B] dark:text-[#E3E2E0]">
                  Email or User Code
                </span>
                <div className="relative flex items-center">
                  <span
                    aria-hidden="true"
                    className="material-symbols-outlined text-[20px] font-semibold text-[#07241A] dark:text-white absolute left-3.5 pointer-events-none"
                  >
                    person
                  </span>
                  <input
                    id="identifier-input"
                    type="text"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="Enter email or user code"
                    autoComplete="username"
                    required
                    className={inputCls}
                  />
                </div>
                {getFieldError('identifier') && (
                  <span className="text-[11px] text-[#BA1A1A] dark:text-[#FFB4AB]">
                    {getFieldError('identifier')}
                  </span>
                )}
              </label>

              {/* Password Field */}
              <div className="flex flex-col gap-1 w-full">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="password-input"
                    className="font-['Instrument_Sans',sans-serif] text-[12px] leading-[16px] tracking-[0.2px] font-semibold text-[#1A1C1B] dark:text-[#E3E2E0]"
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => switchView('forgot')}
                    className="font-['Instrument_Sans',sans-serif] text-[12px] leading-[16px] tracking-[0.2px] font-semibold text-[#07241A] dark:text-[#AECEBE] hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative flex items-center">
                  <span
                    aria-hidden="true"
                    className="material-symbols-outlined text-[20px] font-semibold text-[#07241A] dark:text-white absolute left-3.5 pointer-events-none"
                  >
                    lock
                  </span>
                  <input
                    id="password-input"
                    type={showPass ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    required
                    className={`${inputCls} pr-11`}
                  />
                  <button
                    type="button"
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPass((prev) => !prev)}
                    className="absolute right-2 inline-flex items-center justify-center w-8 h-8 rounded-full text-[#424844] dark:text-[#C1C8C3] hover:bg-[#EEEEEB] dark:hover:bg-[#1E201F] transition-colors duration-150 ease-out cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      {showPass ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
                {getFieldError('password') && (
                  <span className="text-[11px] text-[#BA1A1A] dark:text-[#FFB4AB]">
                    {getFieldError('password')}
                  </span>
                )}
              </div>

              {/* Primary Sign In CTA */}
              <button
                type="submit"
                disabled={loading}
                className={`${btnBaseCls} mt-1 rounded-[14px] bg-[#073B2B] text-white transition-all duration-200 hover:bg-[#0A4936] shadow-[inset_0_-2px_0_rgba(200,138,43,0.9),0_8px_18px_rgba(7,59,43,0.22)] hover:shadow-[inset_0_-2px_0_rgba(226,168,59,0.95),0_10px_22px_rgba(7,59,43,0.28)] focus-visible:outline-[#073B2B]`}
              >
                {loading ? (
                  <ButtonSpinner />
                ) : (
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    login
                  </span>
                )}
                <span>{loading ? 'Signing In...' : 'Sign In'}</span>
              </button>
            </form>
          )}
        </div>

        {/* Mobile Footer Copyright */}
        <footer className="lg:hidden text-center pt-4">
          <p className="font-['Instrument_Sans',sans-serif] text-[12px] leading-[16px] tracking-[0.1px] text-[#424844] dark:text-[#C1C8C3]">
            © 2026 Julfkar Rice &amp; Pulses Mill ERP. All rights reserved.
          </p>
        </footer>
        <div className="hidden lg:block" />
      </section>
    </main>
  );
}
