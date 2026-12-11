import { useNavigate } from 'react-router';
import { LuFileQuestion, LuArrowLeft } from 'react-icons/lu';
import Button from '@/components/ui/Button';

export default function Error404Page() {
  const navigate = useNavigate();
  return (
    <div className="rounded-lg border border-border bg-surface p-10 text-center max-w-lg mx-auto my-10">
      <LuFileQuestion className="h-12 w-12 text-warning mx-auto mb-3" />
      <h1 className="text-2xl font-bold text-main">404 — Page Not Found</h1>
      <p className="text-sm text-muted mt-2">The requested ERP screen or voucher route does not exist.</p>
      <div className="mt-5 flex justify-center gap-2">
        <Button variant="outline" icon={LuArrowLeft} onClick={() => navigate(-1)}>
          Go Back
        </Button>
        <Button onClick={() => navigate('/dashboard')}>Dashboard</Button>
      </div>
    </div>
  );
}
