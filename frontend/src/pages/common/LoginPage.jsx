import { useState, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, Link } from 'react-router';
import { motion, useReducedMotion } from 'framer-motion';
import {
  LuEye,
  LuEyeOff,
  LuLogIn,
  LuCircleAlert,
  LuUser,
  LuLock,
  LuFactory,
} from 'react-icons/lu';
import { loginUser, switchDemoRole, clearAuthError, selectTheme } from '@/store/slices/authSlice';
import { ROLES } from '@/utils/constants';
import { pushToast } from '@/store/actions';
import AuthCardShell from '@/components/auth/AuthCardShell';

export default function LoginPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const prefersReduced = useReducedMotion();
  const { currentUser, loading, error } = useSelector((state) => state.auth);
  const isDark = useSelector(selectTheme) === 'dark';

  const [email, setEmail] = useState('owner@demo.in');
  const [password, setPassword] = useState('demo123');
  const [showPass, setShowPass] = useState(false);
  const [formErr, setFormErr] = useState('');

  useEffect(() => {
    if (currentUser) {
      const role = ROLES.find((r) => r.code === currentUser.roleCode);
      navigate(role?.landing || '/dashboard', { replace: true });
    }
  }, [currentUser, navigate]);

  useEffect(() => () => dispatch(clearAuthError()), [dispatch]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormErr('');
    if (!email.trim() || !password.trim()) {
      setFormErr('Please enter both email and password.');
      return;
    }
    try {
      const res = await dispatch(loginUser({ email, password })).unwrap();
      dispatch(pushToast({ type: 'success', message: `Welcome back, ${res.user.name}` }));
      navigate(res.role.landing, { replace: true });
    } catch {
      // handled in slice
    }
  };

  const handleQuickLogin = async (role) => {
    const res = await dispatch(switchDemoRole(role.code)).unwrap();
    dispatch(pushToast({ type: 'success', message: `Signed in as ${res.role.name}` }));
    navigate(res.role.landing, { replace: true });
  };

  return (
    <AuthCardShell
      title="Welcome Back"
      subtitle="Sign in to manage your mill operations"
      compactHeader
    >
      {/* Sign In Form */}
      <form onSubmit={handleSubmit} className="space-y-2">
        {(error || formErr) && (
          <motion.div
            initial={prefersReduced ? false : { x: -4, opacity: 0 }}
            animate={prefersReduced ? undefined : { x: [0, -5, 5, -3, 0], opacity: 1 }}
            transition={{ duration: 0.35 }}
            className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger-soft p-2 text-xs text-danger"
          >
            <LuCircleAlert className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{formErr || error}</span>
          </motion.div>
        )}

        {/* Work Email */}
        <div>
          <label htmlFor="login-email" className="sr-only">
            Work Email
          </label>
          <div className="relative">
            <LuUser
              className={`pointer-events-none z-10 absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 ${
                isDark ? 'text-[#A2ACA0]' : 'text-[#202B27]/70'
              }`}
            />
            <input
              id="login-email"
              aria-label="Work Email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Work Email"
              autoComplete="email"
              className={`w-full h-9 rounded-lg border pl-9 pr-3 text-[13px] outline-none transition-all ${
                isDark
                  ? 'bg-[#141B14] border-[#3A483A] text-[#F3F0E6] placeholder:text-[#7E897C] focus:border-[#FFAD5E] focus:ring-2 focus:ring-[#FFAD5E]/20'
                  : 'bg-[#F8F7F1] border-[#D4CEBD] text-[#202B27] placeholder:text-[#69716A]/85 focus:border-[#303D30] focus:ring-2 focus:ring-[#303D30]/12'
              }`}
            />
          </div>
        </div>

        {/* Password */}
        <div>
          <label htmlFor="login-password" className="sr-only">
            Password
          </label>
          <div className="relative">
            <LuLock
              className={`pointer-events-none z-10 absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 ${
                isDark ? 'text-[#A2ACA0]' : 'text-[#202B27]/70'
              }`}
            />
            <input
              id="login-password"
              aria-label="Password"
              type={showPass ? 'text' : 'password'}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              autoComplete="current-password"
              className={`w-full h-9 rounded-lg border pl-9 pr-9 text-[13px] outline-none transition-all ${
                isDark
                  ? 'bg-[#141B14] border-[#3A483A] text-[#F3F0E6] placeholder:text-[#7E897C] focus:border-[#FFAD5E] focus:ring-2 focus:ring-[#FFAD5E]/20'
                  : 'bg-[#F8F7F1] border-[#D4CEBD] text-[#202B27] placeholder:text-[#69716A]/85 focus:border-[#303D30] focus:ring-2 focus:ring-[#303D30]/12'
              }`}
            />
            <button
              type="button"
              onClick={() => setShowPass((s) => !s)}
              aria-label={showPass ? 'Hide password' : 'Show password'}
              className={`z-10 absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md transition-colors cursor-pointer ${
                isDark
                  ? 'text-[#A2ACA0] hover:text-[#F3F0E6]'
                  : 'text-[#69716A] hover:text-[#202B27]'
              }`}
            >
              {showPass ? <LuEyeOff className="h-4 w-4" /> : <LuEye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mill Meta + Forgot Password */}
        <div className="flex items-center justify-between text-[11.5px]">
          <span className={`inline-flex items-center gap-1.5 font-medium ${isDark ? 'text-[#B5BEB2]' : 'text-[#202B27]'}`}>
            <LuFactory className={`h-3.5 w-3.5 ${isDark ? 'text-[#FFAD5E]' : 'text-[#303D30]'}`} />
            <span>FY 2026-27 • Gondia Mill</span>
          </span>
          <Link
            to="/forgot-password"
            className={`font-medium hover:underline transition-colors ${
              isDark ? 'text-[#FFAD5E]' : 'text-[#202B27] hover:text-[#46563D]'
            }`}
          >
            Forgot password?
          </Link>
        </div>

        {/* Primary Sign In Button */}
        <button
          type="submit"
          disabled={loading}
          className={`w-full h-9 flex items-center justify-center gap-2 rounded-lg px-4 text-[13px] font-semibold shadow-sm transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
            isDark
              ? 'bg-[#FFAD5E] hover:bg-[#f49f4c] text-[#202B27]'
              : 'bg-[#303D30] hover:bg-[#46563D] active:bg-[#242F24] text-[#FAF9F5]'
          }`}
        >
          <LuLogIn className="h-4 w-4" />
          <span>{loading ? 'Signing In...' : 'Sign In'}</span>
        </button>
      </form>

      {/* One-Click Demo Role Access Divider */}
      <div className="relative flex items-center my-2">
        <div className={`flex-1 h-px ${isDark ? 'bg-[#3A483A]' : 'bg-[#D4CEBD]'}`} />
        <span
          className={`px-2.5 text-[9.5px] font-bold uppercase tracking-[0.09em] ${
            isDark ? 'text-[#A2ACA0]' : 'text-[#202B27]/80'
          }`}
        >
          One-Click Demo Role Access
        </span>
        <div className={`flex-1 h-px ${isDark ? 'bg-[#3A483A]' : 'bg-[#D4CEBD]'}`} />
      </div>

      {/* 2-Column Demo Role Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {ROLES.map((role, index) => (
          <motion.button
            key={role.code}
            type="button"
            disabled={loading}
            onClick={() => handleQuickLogin(role)}
            initial={prefersReduced ? false : { opacity: 0, x: 14 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{
              duration: prefersReduced ? 0.1 : 0.35,
              delay: prefersReduced ? 0 : 0.12 + index * 0.035,
              ease: [0.16, 1, 0.3, 1],
            }}
            className={`group flex items-center gap-2 text-left rounded-lg border px-2.5 py-1.5 transition-colors cursor-pointer disabled:opacity-60 ${
              isDark
                ? 'bg-[#242E25] border-[#3A483A] hover:border-[#FFAD5E]/65 hover:bg-[#2C382D]'
                : 'bg-[#ECE9DC]/75 border-[#D4CEBD]/65 hover:border-[#46563D] hover:bg-[#E4E0CE]'
            }`}
          >
            <span
              className={`h-7 w-7 rounded-md flex items-center justify-center text-[10px] font-bold shrink-0 transition-colors ${
                isDark
                  ? 'bg-[#303D30] text-[#FFAD5E] border border-[#46563D]'
                  : 'bg-[#303D30] text-[#FAF9F5] group-hover:bg-[#46563D]'
              }`}
            >
              {role.code}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11.5px] font-semibold leading-tight truncate">
                {role.name}
              </p>
              <p
                className={`text-[10px] leading-tight mt-0.5 truncate ${
                  isDark ? 'text-[#A2ACA0]' : 'text-[#69716A]'
                }`}
              >
                {role.email}
              </p>
            </div>
          </motion.button>
        ))}
      </div>
    </AuthCardShell>
  );
}
