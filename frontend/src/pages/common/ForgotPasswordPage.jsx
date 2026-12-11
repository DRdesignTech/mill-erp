import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useSelector } from 'react-redux';
import { LuMail, LuArrowLeft, LuCircleCheck, LuCircleAlert, LuArrowRight } from 'react-icons/lu';
import { authService } from '@/services/authService';
import { selectTheme } from '@/store/slices/authSlice';
import AuthCardShell from '@/components/auth/AuthCardShell';

export default function ForgotPasswordPage() {
  const navigate = useNavigate();
  const isDark = useSelector(selectTheme) === 'dark';
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await authService.requestPasswordReset({ email });
      setSent(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCardShell
      title="Forgot Password"
      subtitle="Simulated password reset link for demo accounts"
    >
      {sent ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-lg border border-success/40 bg-success-soft p-3 text-xs text-success leading-relaxed">
            <LuCircleCheck className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              Reset instructions generated for <strong>{email}</strong>. Use demo token{' '}
              <strong>DEMO-RESET-2026</strong> on the next step.
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate('/reset-password')}
            className={`w-full h-10 flex items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold shadow-sm transition-all cursor-pointer ${
              isDark
                ? 'bg-[#FFAD5E] hover:bg-[#f49f4c] text-[#202B27]'
                : 'bg-[#303D30] hover:bg-[#46563D] active:bg-[#242F24] text-[#FAF9F5]'
            }`}
          >
            <span>Continue to Reset Password</span>
            <LuArrowRight className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3.5">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger-soft p-2.5 text-xs text-danger">
              <LuCircleAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="forgot-email"
              className={`block text-xs font-semibold mb-1.5 ${isDark ? 'text-[#B5BEB2]' : 'text-[#202B27]'}`}
            >
              Registered Email <span className="text-danger">*</span>
            </label>
            <div className="relative">
              <LuMail
                className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 ${
                  isDark ? 'text-[#A2ACA0]' : 'text-[#202B27]/70'
                }`}
              />
              <input
                id="forgot-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@demo.in"
                autoComplete="email"
                className={`w-full h-10 rounded-lg border pl-9 pr-3 text-sm outline-none transition-all ${
                  error
                    ? 'border-danger focus:ring-2 focus:ring-danger/20'
                    : isDark
                      ? 'bg-[#141B14] border-[#3A483A] text-[#F3F0E6] placeholder:text-[#7E897C] focus:border-[#FFAD5E] focus:ring-2 focus:ring-[#FFAD5E]/20'
                      : 'bg-[#F8F7F1] border-[#D4CEBD] text-[#202B27] placeholder:text-[#69716A]/85 focus:border-[#303D30] focus:ring-2 focus:ring-[#303D30]/12'
                }`}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className={`w-full h-10 flex items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold shadow-sm transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
              isDark
                ? 'bg-[#FFAD5E] hover:bg-[#f49f4c] text-[#202B27]'
                : 'bg-[#303D30] hover:bg-[#46563D] active:bg-[#242F24] text-[#FAF9F5]'
            }`}
          >
            <LuMail className="h-4 w-4" />
            <span>{loading ? 'Sending...' : 'Send Reset Instructions'}</span>
          </button>
        </form>
      )}

      <div className={`mt-4 pt-3 border-t text-center ${isDark ? 'border-[#3A483A]' : 'border-[#D4CEBD]/75'}`}>
        <Link
          to="/login"
          className={`inline-flex items-center gap-1.5 text-xs font-medium hover:underline transition-colors ${
            isDark ? 'text-[#FFAD5E]' : 'text-[#303D30] hover:text-[#46563D]'
          }`}
        >
          <LuArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Login</span>
        </Link>
      </div>
    </AuthCardShell>
  );
}
