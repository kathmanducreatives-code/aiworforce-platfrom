import { STATUS, type Status } from './capabilities';

export const StatusChip = ({ status }: { status: Status }) => (
  <span className={`inline-block whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STATUS[status].chip}`}>
    {STATUS[status].label}
  </span>
);
