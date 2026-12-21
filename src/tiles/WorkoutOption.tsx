import type { ReactNode } from 'react';

const icons = {
  templates: 'M3 4h7v7H3z M14 4h7v7h-7z M3 15h7v5H3z M14 15h7v5h-7z',
  intervals: 'M2 19h3V9h5v10h4V4h5v15h3',
  ftp: 'M3 18a10 10 0 1 1 18 0 M12 14l5-6 M5 10l2 1 M12 5v2 M17 18H7',
};

interface Props {
  icon: keyof typeof icons;
  title: string;
  hint: string;
  children: ReactNode;
}

export function WorkoutOption({ icon, title, hint, children }: Props) {
  return (
    <details className="workout-option" name="workout-options">
      <summary>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
          <path d={icons[icon]} />
        </svg>
        <span><strong>{title}</strong><small>{hint}</small></span>
      </summary>
      {children}
    </details>
  );
}
