import { Logger } from "@nestjs/common";
import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import type { SmtpSettings } from "../config/app-settings.ts";

export type Mail = {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
};

/** Versand von E-Mails (Magic Link, Einladungen). Abstrakte Klasse als Injektions-Token. */
export abstract class Mailer {
  abstract send(mail: Mail): Promise<void>;
}

/** Versand über SMTP, im Betrieb über Infomaniak (FA-103). */
export class SmtpMailer implements Mailer {
  private readonly transport: Transporter;

  constructor(
    settings: SmtpSettings,
    private readonly from: string,
  ) {
    this.transport = nodemailer.createTransport({
      host: settings.host,
      port: settings.port,
      secure: settings.port === 465,
      requireTLS: settings.port !== 465,
      auth:
        settings.user === undefined
          ? undefined
          : { user: settings.user, pass: settings.password ?? "" },
    });
  }

  async send(mail: Mail): Promise<void> {
    await this.transport.sendMail({
      from: this.from,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
    });
  }
}

/** Ohne SMTP (lokale Entwicklung): Mails erscheinen im Log statt im Postfach. */
export class LogMailer implements Mailer {
  private readonly logger = new Logger("Mail");

  async send(mail: Mail): Promise<void> {
    this.logger.log(`An ${mail.to}: ${mail.subject}\n${mail.text}`);
  }
}
