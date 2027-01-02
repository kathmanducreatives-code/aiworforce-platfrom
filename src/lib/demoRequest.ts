import { CONTACT_EMAIL } from './contact';

/** What the visitor typed, as an email they send themselves. Nothing is stored or sent by the page. */
export const demoRequest = (f: Record<string, string>) => ({
  subject: `Early access: ${f.company}`,
  body: `Name: ${f.name}\nCompany: ${f.company}\nWebsite: ${f.website || '-'}\n\nWho we sell to:\n${f.market}\n`,
});

type Request = ReturnType<typeof demoRequest>;
const query = (values: Record<string, string>) =>
  Object.entries(values).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');

// Mail apps expect %0D%0A between lines.
export const mailto = (r: Request) =>
  `mailto:${CONTACT_EMAIL}?${query({ subject: r.subject, body: r.body.replace(/\r?\n/g, '\r\n') })}`;

/** For visitors who read mail in the browser, where a mailto link often does nothing. */
export const webMail = {
  gmail: (r: Request) => `https://mail.google.com/mail/?${query({ view: 'cm', fs: '1', to: CONTACT_EMAIL, su: r.subject, body: r.body })}`,
  outlook: (r: Request) => `https://outlook.office.com/mail/deeplink/compose?${query({ to: CONTACT_EMAIL, subject: r.subject, body: r.body })}`,
};
