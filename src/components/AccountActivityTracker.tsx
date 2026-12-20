/**
 * Mounts account activity tracking for the signed-in account
 * (founder order 2026-12-20). Renders nothing — tracked accounts see
 * no sign of it. Starts/stops with the auth session and reports every
 * route change to src/lib/accountTracking.ts.
 */
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import {
  startAccountTracking,
  stopAccountTracking,
  handleTrackedRouteChange,
} from '@/lib/accountTracking';

const AccountActivityTracker = () => {
  const { user } = useAuth();
  const location = useLocation();

  useEffect(() => {
    if (user?.id) startAccountTracking(user.id);
    else stopAccountTracking();
  }, [user?.id]);

  useEffect(() => {
    handleTrackedRouteChange(location.pathname + location.search);
  }, [location.pathname, location.search]);

  return null;
};

export default AccountActivityTracker;
