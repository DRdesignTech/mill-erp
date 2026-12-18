import { useNavigate } from 'react-router';
import { FaHandPointRight } from 'react-icons/fa';
import Button from '@/components/ui/Button';

export default function Error403Page() {
  const navigate = useNavigate();

  return (
    <div className="min-h-[calc(100vh-140px)] flex items-center justify-center px-4">
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 items-center gap-6 md:gap-10">
        {/* Left: Illustration */}
        <div className="flex justify-center">
          <svg
            viewBox="0 0 360 280"
            className="w-full max-w-[360px] h-auto"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            {/* Warm organic background blob */}
            <path
              d="M66 108C45 154 58 220 112 244C166 268 262 256 294 204C326 152 302 78 246 50C190 22 87 62 66 108Z"
              fill="#EFE5D5"
            />
            {/* Ground line */}
            <line x1="36" y1="238" x2="324" y2="238" stroke="#C8B9A6" strokeWidth="3" strokeLinecap="round" />

            {/* Traffic cone */}
            <path d="M266 238L278 194H290L302 238H266Z" fill="#E07A2E" />
            <path d="M273 214H295L297 222H271L273 214Z" fill="#FFF8EE" />
            <rect x="260" y="234" width="48" height="6" rx="3" fill="#B85D19" />

            {/* Barrier legs */}
            <rect x="86" y="190" width="8" height="48" rx="2" fill="#2F3E35" />
            <rect x="206" y="190" width="8" height="48" rx="2" fill="#2F3E35" />

            {/* Barrier striped board */}
            <rect x="72" y="164" width="156" height="28" rx="5" fill="#F59E0B" stroke="#2F3E35" strokeWidth="3" />
            <path d="M92 164L78 192H92L106 164H92Z" fill="#2F3E35" />
            <path d="M128 164L114 192H128L142 164H128Z" fill="#2F3E35" />
            <path d="M164 164L150 192H164L178 164H164Z" fill="#2F3E35" />
            <path d="M200 164L186 192H200L214 164H200Z" fill="#2F3E35" />

            {/* Shield / Lock badge */}
            <path
              d="M150 54L194 70V106C194 132 175 152 150 160C125 152 106 132 106 106V70L150 54Z"
              fill="#2F3E35"
              stroke="#FFF8EE"
              strokeWidth="4"
            />
            {/* Lock icon inside shield */}
            <rect x="136" y="100" width="28" height="22" rx="4" fill="#F59E0B" />
            <path
              d="M142 100V92C142 87.5817 145.582 84 150 84C154.418 84 158 87.5817 158 92V100"
              stroke="#FFF8EE"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <circle cx="150" cy="111" r="2.5" fill="#2F3E35" />
          </svg>
        </div>

        {/* Right: Content & Actions */}
        <div className="text-center md:text-right space-y-5">
          <div>
            <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight text-main">
              403 Forbidden
            </h1>
            <p className="text-sm md:text-base text-muted mt-2 leading-relaxed">
              Sorry, the requested Mill ERP module
              <br />
              is not available for your role.
            </p>
          </div>

          <div className="space-y-1.5">
            <p className="text-sm font-semibold text-main">What you want to do next?</p>
            <style>{`
              @keyframes pointNudge {
                0%, 100% { transform: translateX(0); }
                50% { transform: translateX(6px); }
              }
            `}</style>
            <p className="text-xs font-semibold text-[#B45309] leading-relaxed max-w-sm md:ml-auto flex items-start justify-center md:justify-end gap-2">
              <span
                style={{ animation: 'pointNudge 1s ease-in-out infinite' }}
                className="inline-flex shrink-0 mt-0.5 text-[#B71C1C]"
                aria-hidden="true"
              >
                <FaHandPointRight className="h-4 w-4" />
              </span>
              <span>
                Your current role does not have permission for this resource. If you are certain you need access, please contact your <span className="text-[#92400E] font-bold">Mill Owner / Administrator</span>.
              </span>
            </p>
          </div>

          <div className="flex flex-wrap justify-center md:justify-end gap-3 pt-1">
            <Button
              variant="outline"
              className="!rounded-none !border-[#E09F67] !text-main font-bold px-5"
              onClick={() => navigate('/dashboard')}
            >
              Go back home
            </Button>
            <Button
              className="!rounded-none !bg-[#F0A868] hover:!bg-[#E59753] !text-main font-bold px-5"
              onClick={() => navigate(-1)}
            >
              Go Back
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
