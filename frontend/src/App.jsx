import { useEffect } from 'react';
import { useSelector } from 'react-redux';
import { MotionConfig } from 'framer-motion';
import { selectTheme } from '@/store/slices/authSlice';
import ErrorBoundary from '@/components/shared/ErrorBoundary';
import AppRoutes from '@/routes/AppRoutes';

export default function App() {
  const theme = useSelector(selectTheme);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <AppRoutes />
      </ErrorBoundary>
    </MotionConfig>
  );
}
