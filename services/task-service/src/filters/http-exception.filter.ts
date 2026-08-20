import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: any, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    
    // Bypass microservice error handling formatting since it isn't HTTP
    if (host.getType() !== 'http') {
      this.logger.error(`Microservice error: ${exception.message || exception}`);
      throw exception;
    }

    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';
    let error = 'Internal Server Error';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse: any = exception.getResponse();

      if (typeof exceptionResponse === 'object') {
        message = exceptionResponse.message || exception.message;
        error = exceptionResponse.error || exception.name;
      } else {
        message = exceptionResponse;
      }
    } else {
      this.logger.error(
        `Unhandled exception: ${exception.message || exception}`,
        exception.stack,
      );
    }

    // Format validation pipes arrays or standard strings
    const displayMessage = Array.isArray(message) ? message[0] : message;

    const payload = {
      statusCode: status,
      message: displayMessage,
      error,
      timestamp: new Date().toISOString(),
      path: request.url,
    };

    response.status(status).json(payload);
  }
}
