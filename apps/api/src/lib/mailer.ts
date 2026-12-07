export interface MailMessage {
  to: string
  subject: string
  text: string
  /** Structured payload (otp, links) so tests and future templates do not scrape text. */
  data?: Record<string, string>
}

/** Outbound mail port. Real SMTP/provider adapter comes later. */
export interface Mailer {
  send(msg: MailMessage): Promise<void>
}

/** Dev adapter: logs to console and keeps the last message per address. */
export class DevMailer implements Mailer {
  readonly last = new Map<string, MailMessage>()
  constructor(private log: (msg: string) => void = (m) => console.log(m)) {}
  async send(msg: MailMessage) {
    this.last.set(msg.to.toLowerCase(), msg)
    this.log(`[dev-mailer] to=${msg.to} subject="${msg.subject}"\n${msg.text}`)
  }
  lastFor(email: string) {
    return this.last.get(email.toLowerCase())
  }
}
