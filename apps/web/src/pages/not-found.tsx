import { Link } from '@tanstack/react-router';
import type { JSX } from 'react';
import { EmptyState } from '../components/ui/page';

export function NotFoundPage(): JSX.Element {
  return (
    <EmptyState title="Page not found">
      <Link to="/" className="text-primary hover:underline">
        Back to Today
      </Link>
    </EmptyState>
  );
}
