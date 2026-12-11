import { useNavigate } from 'react-router';
import { useSelector } from 'react-redux';
import { LuClock, LuLogIn } from 'react-icons/lu';
import { selectTheme } from '@/store/slices/authSlice';
import AuthCardShell from '@/components/auth/AuthCardShell';

export default function SessionExpiredPage() {
  const navigate = useNavigate();
  const isDark = useSelector(selectTheme) === 'dark';

  return (
    <AuthCardShell
      title="Session Expired"
      subtitle="Please sign in again to continue"
    >
      <div className="space-y-4 text-center">
        <div className="mx-auto h-12 w-12 rounded-full bg-warning-soft text-warning flex items-center justify-center">
          <LuClock className="h-6 w-6" />
        </div>
        <p className={`text-xs leading-relaxed ${isDark ? 'text-[#B5BEB2]' : 'text-[#69716A]'}`}>
          For financial data security, your ERP session timed out. Your demo records remain saved locally—sign in again to continue.
        </p>
        <button
          type="button"
          onClick={() => navigate('/login')}
          className={`w-full h-10 flex items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold shadow-sm transition-all cursor-pointer ${
            isDark
              ? 'bg-[#FFAD5E] hover:bg-[#f49f4c] text-[#202B27]'
              : 'bg-[#303D30] hover:bg-[#46563D] active:bg-[#242F24] text-[#FAF9F5]'
          }`}
        >
          <LuLogIn className="h-4 w-4" />
          <span>Sign In Again</span>
        </button>
      </div>
    </AuthCardShell>
  );
}
