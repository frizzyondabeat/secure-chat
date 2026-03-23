import { createBrowserRouter, Navigate } from 'react-router-dom';
import { authRoutes } from './auth.route';
import { chatRoutes } from './chat.route';
import { useAuthStore } from '@/store/auth.store';
import React from 'react';

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const token = useAuthStore((state) => state.accessToken);
  if (!token) return <Navigate to="/login" replace />;
  return <>{children}</>;
};

const PublicRoute = ({ children }: { children: React.ReactNode }) => {
  const token = useAuthStore((state) => state.accessToken);
  if (token) return <Navigate to="/" replace />;
  return <>{children}</>;
};

export const router = createBrowserRouter([
  {
    path: '/',
    element: <ProtectedRoute><chatRoutes.element /></ProtectedRoute>,
    children: chatRoutes.children,
  },
  {
    path: '/login',
    element: <PublicRoute><authRoutes.element /></PublicRoute>,
  },
  {
    path: '/register',
    element: <PublicRoute><authRoutes.registerElement /></PublicRoute>,
  },
]);
