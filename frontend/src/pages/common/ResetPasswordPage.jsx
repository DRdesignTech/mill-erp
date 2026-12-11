import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import {
  LuKeyRound,
  LuArrowLeft,
  LuLock,
  LuShieldCheck,
  LuEye,
  LuEyeOff,
  LuCircleAlert,
} from 'react-icons/lu';
import { authService } from '@/services/authService';
import { selectTheme } from '@/store/slices/authSlice';
import { pushToast } from '@/store/actions';
import AuthCardShell from '@/components/auth/AuthCardShell';

export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const isDark = useSelector(selectTheme) === 'dark';

  const [token, setToken] = useState('DEMO-RESET-2026');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (newPass !== confirmPass) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      await authService.resetPassword({ token, newPassword: newPass });
      dispatch(
        pushToast({
          type: 'success',
          message: 'Password updated (demo simulated). Sign in with demo123 or your new password.',
        }),
      );
      navigate('/login');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const baseInputClass = isDark
    ? 'bg-[#141B14] border-[#3A483A] text-[#F3F0E6] placeholder:text-[#7E897C] focus:border-[#FFAD5E] focus:ring-2 focus:ring-[#FFAD5E]/20'
    : 'bg-[#F8F7F1] border-[#D4CEBD] text-[#202B27] placeholder:text-[#69716A]/85 focus:border-[#303D30] focus:ring-2 focus:ring-[#303D30]/12';

  return (
    <AuthCardShell
      title="Reset Password"
      subtitle="Enter your reset token and new password"
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger-soft p-2.5 text-xs text-danger">
            <LuCircleAlert className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label
            htmlFor="reset-token"
            className={`block text-xs font-semibold mb-1 ${isDark ? 'text-[#B5BEB2]' : 'text-[#202B27]'}`}
          >
            Reset Token <span className="text-danger">*</span>
          </label>
          <div className="relative">
            <LuShieldCheck
              className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 ${
                isDark ? 'text-[#A2ACA0]' : 'text-[#202B27]/70'
              }`}
            />
            <input
              id="reset-token"
              type="text"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="DEMO-RESET-2026"
              className={`w-full h-10 rounded-lg border pl-9 pr-3 text-sm outline-none transition-all ${baseInputClass}`}
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="new-password"
            className={`block text-xs font-semibold mb-1 ${isDark ? 'text-[#B5BEB2]' : 'text-[#202B27]'}`}
          >
            New Password <span className="text-danger">*</span>
          </label>
          <div className="relative">
            <LuLock
              className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 ${
                isDark ? 'text-[#A2ACA0]' : 'text-[#202B27]/70'
              }`}
            />
            <input
              id="new-password"
              type={showNew ? 'text' : 'password'}
              required
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="Enter new password"
              autoComplete="new-password"
              className={`w-full h-10 rounded-lg border pl-9 pr-9 text-sm outline-none transition-all ${baseInputClass}`}
            />
            <button
              type="button"
              onClick={() => setShowNew((s) => !s)}
              aria-label={showNew ? 'Hide password' : 'Show password'}
              className={`absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md transition-colors cursor-pointer ${
                isDark ? 'text-[#A2ACA0] hover:text-[#F3F0E6]' : 'text-[#69716A] hover:text-[#202B27]'
              }`}
            >
              {showNew ? <LuEyeOff className="h-4 w-4" /> : <LuEye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="confirm-password"
            className={`block text-xs font-semibold mb-1 ${isDark ? 'text-[#B5BEB2]' : 'text-[#202B27]'}`}
          >
            Confirm Password <span className="text-danger">*</span>
          </label>
          <div className="relative">
            <LuLock
              className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 ${
                isDark ? 'text-[#A2ACA0]' : 'text-[#202B27]/70'
              }`}
            />
            <input
              id="confirm-password"
              type={showConfirm ? 'text' : 'password'}
              required
              value={confirmPass}
              onChange={(e) => setConfirmPass(e.target.value)}
              placeholder="Confirm new password"
              autoComplete="new-password"
              className={`w-full h-10 rounded-lg border pl-9 pr-9 text-sm outline-none transition-all ${
                error
                  ? `border-danger focus:ring-2 focus:ring-danger/20 ${isDark ? 'bg-[#141B14] text-[#F3F0E6]' : 'bg-[#F8F7F1] text-[#202B27]'}`
                  : baseInputClass
              }`}
            />
            <button
              type="button"
              onClick={() => setShowConfirm((s) => !s)}
              aria-label={showConfirm ? 'Hide password' : 'Show password'}
              className={`absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md transition-colors cursor-pointer ${
                isDark ? 'text-[#A2ACA0] hover:text-[#F3F0E6]' : 'text-[#69716A] hover:text-[#202B27]'
              }`}
            >
              {showConfirm ? <LuEyeOff className="h-4 w-4" /> : <LuEye className="h-4 w-4" />}
            </button>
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
          <LuKeyRound className="h-4 w-4" />
          <span>{loading ? 'Updating...' : 'Update Password'}</span>
        </button>
      </form>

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
