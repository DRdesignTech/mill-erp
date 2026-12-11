import { useNavigate } from 'react-router';
import { LuShieldAlert, LuArrowLeft } from 'react-icons/lu';
import Button from '@/components/ui/Button';

export default function Error403Page() {
  const navigate = useNavigate();
  return (
    <div className="rounded-lg border border-border bg-surface p-10 text-center max-w-lg mx-auto my-10">
      <LuShieldAlert className="h-12 w-12 text-danger mx-auto mb-3" />
      <h1 className="text-2xl font-bold text-main">403 — Access Restricted</h1>
      <p className="text-sm text-muted mt-2">
        Your current role does not have permission to view this module. Contact the Owner to update role permissions.
      </p>
      <div className="mt-5 flex justify-center gap-2">
        <Button variant="outline" icon={LuArrowLeft} onClick={() => navigate(-1)}>
          Go Back
        </Button>
        <Button onClick={() => navigate('/dashboard')}>Go to Dashboard</Button>
      </div>
    </div>
  );
}
