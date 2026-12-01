import { reminderTitle } from '../forms/ReminderForm.jsx';

// The red dot in a Track card's top-left corner while one of its reminders
// (Settings → Notifications) is overdue. `due` is those reminders; none, no dot.
export default function DueDot({ due }) {
  if (!due?.length) return null;
  const label = `Reminder due: ${due.map(reminderTitle).join(', ')}`;
  return <span className="due-dot" role="img" aria-label={label} title={label} />;
}
