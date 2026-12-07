import nodemailer, { type Transporter } from 'nodemailer'
import type { MailMessage, Mailer } from './mailer'

export interface SmtpOptions {
  host: string
  port: number
  user: string
  pass: string
  from: string
}

export class SmtpMailer implements Mailer {
  constructor(
    private readonly opts: SmtpOptions,
    private readonly transport: Pick<Transporter, 'sendMail'> = nodemailer.createTransport({
      host: opts.host,
      port: opts.port,
      secure: opts.port === 465,
      auth: { user: opts.user, pass: opts.pass },
    }),
  ) {}
  async send(msg: MailMessage) {
    await this.transport.sendMail({ from: this.opts.from, to: msg.to, subject: msg.subject, text: msg.text })
  }
}
