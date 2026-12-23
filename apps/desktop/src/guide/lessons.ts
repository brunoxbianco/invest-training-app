import { useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface Lesson {
  id: string;
  title: string;
  teaser: string;
  body: string[];
}

const STORAGE_KEY = 'invest.readLessons';

function readStored(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/** Lesson texts for the current language and which of them were opened. */
export function useLessons() {
  const { t } = useTranslation();
  const [read, setRead] = useState(readStored);
  const lessons = t('lessons', { returnObjects: true }) as unknown as Lesson[];

  function markRead(id: string) {
    setRead((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Progress is a convenience; reading still works without storage
      }
      return next;
    });
  }

  return { lessons, read, markRead };
}
