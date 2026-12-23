import type { Feedback } from '../hooks/useOrderSubmit';

const TONE = { success: 'text-up', info: 'text-warn', error: 'text-down' };

export function FeedbackNote({ feedback }: { feedback: Feedback | null }) {
  if (!feedback) return null;
  return (
    <p
      role="status"
      className={`rounded-md border border-line p-2.5 text-sm ${TONE[feedback.kind]}`}
    >
      {feedback.message}
    </p>
  );
}
