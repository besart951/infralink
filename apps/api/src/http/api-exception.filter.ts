import type { ArgumentsHost, ExceptionFilter } from "@nestjs/common";
import { Catch, HttpException, HttpStatus, Logger } from "@nestjs/common";
import type { Response } from "express";
import type { ApiErrorBody } from "./api-error.ts";
import { isApiErrorBody } from "./api-error.ts";

function codeFor(status: number): string {
  switch (status) {
    case 400:
      return "VALIDATION";
    case 401:
      return "UNAUTHENTICATED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 409:
      return "CONFLICT";
    case 413:
      return "PAYLOAD_TOO_LARGE";
    default:
      return `HTTP_${status}`;
  }
}

/** Antwortkörper einer HttpException: Text oder Nests `{ message }`. */
type HttpExceptionPayload = string | { readonly message?: unknown };

function messageOf(response: HttpExceptionPayload): string {
  if (typeof response === "string") {
    return response;
  }
  {
    const { message } = response;
    if (typeof message === "string") {
      return message;
    }
    if (Array.isArray(message)) {
      return message.map(String).join("; ");
    }
  }
  return "Fehler";
}

/**
 * Alle Fehler verlassen die API im Format `ApiErrorBody`. Unerwartete Fehler werden protokolliert und ohne
 * interne Details als 500 beantwortet.
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger("ApiExceptionFilter");

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const body = this.toBody(exception);
    response.status(body.statusCode).json(body);
  }

  private toBody(exception: unknown): ApiErrorBody {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();
      if (isApiErrorBody(payload)) {
        return payload;
      }
      const nestPayload: HttpExceptionPayload =
        typeof payload === "string" || "message" in payload ? payload : "Fehler";
      // Nest und Multer melden zu grosse Anfragen englisch; die Oberfläche zeigt Meldungen auf Deutsch (de-CH).
      const message =
        status === HttpStatus.PAYLOAD_TOO_LARGE
          ? "Die Anfrage bzw. Datei ist zu gross."
          : messageOf(nestPayload);
      return { statusCode: status, code: codeFor(status), message };
    }
    this.logger.error(
      exception instanceof Error ? (exception.stack ?? exception.message) : String(exception),
    );
    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: "INTERNAL",
      message: "Interner Fehler",
    };
  }
}
