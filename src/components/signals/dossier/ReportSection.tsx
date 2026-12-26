// One section of the report. In a wide report its heading sits in the margin; in a narrow one, above the text.
import type { ReactNode } from 'react';
interface Props { title: string; /** Who is speaking, when that matters. */ by?: ReactNode; kind?: 'interpretation' | 'action'; label?: string; testId?: string; children: ReactNode }
export default function ReportSection({ title, by, kind, label, testId, children }: Props) {
  return (
    <section className="sd-sec" data-kind={kind} aria-label={label ?? title} data-testid={testId}>
      <div className="sd-sec__h"><h3>{title}</h3>{by && <p>{by}</p>}</div>
      <div className="sd-sec__b">{children}</div>
    </section>
  );
}
