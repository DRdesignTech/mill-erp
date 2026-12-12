import { useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuSave, LuKeyRound } from 'react-icons/lu';
import { updateOwnProfile, selectCurrentRoleObj, changePasswordThunk } from '@/store/slices/authSlice';
import { updateUserProfile } from '@/store/slices/adminSlice';
import { pushToast } from '@/store/actions';
import { isValidMobile } from '@/utils/validators';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

export default function ProfilePage() {
  const dispatch = useDispatch();
  const user = useSelector((state) => state.auth.currentUser);
  const changePasswordLoading = useSelector((state) => state.auth.changePasswordLoading);
  const roleObj = useSelector(selectCurrentRoleObj);

  const [name, setName] = useState(user?.name || '');
  const [mobile, setMobile] = useState(user?.mobile || '');
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [error, setError] = useState('');
  const [passErr, setPassErr] = useState('');

  const handleSaveProfile = (e) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) return setError('Name is required.');
    if (!isValidMobile(mobile)) return setError('Enter a valid 10-digit Indian mobile number.');
    dispatch(updateOwnProfile({ name: name.trim(), mobile: mobile.trim() }));
    dispatch(updateUserProfile({ id: user.id, name: name.trim(), mobile: mobile.trim() }));
    dispatch(pushToast({ type: 'success', message: 'Profile updated.' }));
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPassErr('');
    if (!curPass) return setPassErr('Enter your current password.');
    if (newPass.length < 8) return setPassErr('New password must be at least 8 characters.');
    if (newPass !== confirmPass) return setPassErr('Passwords do not match.');
    try {
      await dispatch(
        changePasswordThunk({ currentPassword: curPass, newPassword: newPass }),
      ).unwrap();
      setCurPass('');
      setNewPass('');
      setConfirmPass('');
      dispatch(pushToast({ type: 'success', message: 'Password updated successfully.' }));
    } catch (err) {
      setPassErr(err?.message || 'Failed to update password.');
    }
  };

  return (
    <div>
      <PageHeader title="My Profile & Security" subtitle="Manage your account details and password" badge={<Badge status={user?.status || 'Active'} />} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Account Information" subtitle={`Role: ${roleObj?.name} (${user?.roleCode})`}>
          <form onSubmit={handleSaveProfile} className="space-y-3">
            <Input label="Full Name" required value={name} onChange={(e) => setName(e.target.value)} error={error} />
            <Input label="Email Address" disabled value={user?.email || ''} />
            <Input label="Mobile Number" required value={mobile} onChange={(e) => setMobile(e.target.value)} />
            <Input label="Designation" disabled value={user?.designation || roleObj?.name || ''} />
            <Button type="submit" icon={LuSave} size="sm">
              Save Changes
            </Button>
          </form>
        </Card>

        <Card title="Change Password" subtitle="Update login password">
          <form onSubmit={handleChangePassword} className="space-y-3">
            <Input label="Current Password" required type="password" value={curPass} onChange={(e) => setCurPass(e.target.value)} />
            <Input label="New Password" required type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} />
            <Input label="Confirm New Password" required type="password" value={confirmPass} onChange={(e) => setConfirmPass(e.target.value)} error={passErr} />
            <Button type="submit" variant="secondary" icon={LuKeyRound} size="sm" disabled={changePasswordLoading}>
              {changePasswordLoading ? 'Updating...' : 'Update Password'}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
