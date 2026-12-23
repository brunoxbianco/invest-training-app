import { useTranslation } from 'react-i18next';
import { useLessons } from './lessons';

export function Learn() {
  const { t } = useTranslation();
  const { lessons, read, markRead } = useLessons();
  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <h1 className="text-2xl font-bold">{t('guide.nav.learn')}</h1>
      {lessons.map((lesson) => (
        <details
          key={lesson.id}
          className="card"
          onToggle={(e) => e.currentTarget.open && markRead(lesson.id)}
        >
          <summary className="font-semibold">
            {read.includes(lesson.id) ? '✅ ' : ''}
            {lesson.title}
          </summary>
          {lesson.body.map((paragraph) => (
            <p key={paragraph} className="mt-3 leading-relaxed">
              {paragraph}
            </p>
          ))}
        </details>
      ))}
    </div>
  );
}
