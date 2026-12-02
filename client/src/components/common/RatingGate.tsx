import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { canControl } from '@fssphone/shared';
import { useAuth } from '../../context/AuthContext';

/**
 * Sends users rated below S1, or not on the controller list, back to the home page. This is only for convenience;
 * the server makes the real check when a controller signs on. Use inside ProtectedRoute.
 */
export default function RatingGate({ children }: { children: ReactNode }) {
  const { user, isController } = useAuth();
  return canControl(user?.rating) && isController ? <>{children}</> : <Navigate to="/" replace />;
}
