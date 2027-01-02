import { ERROR_NOTIFICATION_SHOW_MS } from '../app/constants';
import { logger } from '../app/container';
import { useNotificationStore } from '../stores/useNotificationStore';
import { objectStringify } from '../utilities/errorUtil';

export class AppError extends Error {
  public readonly context?: string;
  public readonly userMessage?: string;
  public readonly cause?: unknown;

  public constructor(techMessage: string, context?: string, userMessage?: string, cause?: unknown) {
    super(techMessage);
    this.name = 'AppError';
    this.context = context;
    this.userMessage = userMessage;
    this.cause = cause;
  }
}

export interface ErrorOptions {
  readonly defaultMessage?: string;
  readonly genericMessage?: string;
  readonly shouldLog?: boolean;
  readonly shouldNotify?: boolean;
}

export type AttemptResult<T> = { readonly result: T; readonly error: null } | { readonly result: null; readonly error: AppError };

export class ErrorHandler {
  private static readonly DEFAULT_MESSAGE = 'An unexpected error occurred. Please try again, or check the console for details.';
  private static readonly DEFAULT_ERROR_CONFIG: Readonly<ErrorOptions> = {
    defaultMessage: ErrorHandler.DEFAULT_MESSAGE,
    shouldLog: true,
    shouldNotify: true,
  };

  private static readonly NOTIFICATION_TITLE = 'Application Error';

  public assert(condition: unknown, techMessage: string, context?: string, options: Partial<ErrorOptions> = {}): asserts condition {
    if (condition) {
      return;
    }

    const error = new AppError(techMessage, context, options.genericMessage ?? options.defaultMessage ?? ErrorHandler.DEFAULT_MESSAGE);
    this.handle(error, undefined, options);
    throw error;
  }

  public attempt<T>(fn: () => T, context?: string, options?: Partial<ErrorOptions>): AttemptResult<T> {
    try {
      return { result: fn(), error: null };
    } catch (error: unknown) {
      return { result: null, error: this.handle(error, context || 'Sync Operation', options) };
    }
  }

  public async attemptAsync<T>(fn: () => T | Promise<T>, context?: string, options?: Partial<ErrorOptions>): Promise<AttemptResult<T>> {
    try {
      return { result: await fn(), error: null };
    } catch (error: unknown) {
      return { result: null, error: this.handle(error, context || 'Async Operation', options) };
    }
  }

  public handle(error: unknown, callerContext?: string, options: Partial<ErrorOptions> = {}): AppError {
    const handlerOptions = { ...ErrorHandler.DEFAULT_ERROR_CONFIG, ...options };
    const defaultMessage = handlerOptions.defaultMessage ?? ErrorHandler.DEFAULT_MESSAGE;
    const newError = this.buildError(error, callerContext, defaultMessage, handlerOptions.genericMessage);
    const effectiveContext = newError.context ?? 'Application';

    if (handlerOptions.shouldLog) {
      logger.error(`Context: ${effectiveContext} | ${newError.name}: ${newError.message}`, {
        cause: newError.cause,
        stack: newError.stack,
        userMessage: newError.userMessage,
      });
    }

    if (handlerOptions.shouldNotify) {
      this.notify(newError.userMessage ?? defaultMessage, defaultMessage, newError.message);
    }

    return newError;
  }

  private notify(displayMessage: string, defaultMessage: string, originalMessage: string): void {
    const messageToShow = displayMessage.trim() || defaultMessage;
    try {
      useNotificationStore.getState().show(messageToShow, 'error', ErrorHandler.NOTIFICATION_TITLE, ERROR_NOTIFICATION_SHOW_MS);
    } catch (notificationError) {
      logger.error('ErrorHandler: Failed to show a notification due to an internal notification system error.', {
        notificationSystemError: notificationError,
        originalError: originalMessage,
      });
    }
  }

  private buildError(error: unknown, callerContext?: string, defaultMessage?: string, genericMessage?: string): AppError {
    const userMsg = genericMessage ?? defaultMessage;

    if (error instanceof AppError) {
      const context = callerContext ?? error.context;
      const displayMessage = error.userMessage ?? userMsg;
      if (context === error.context && displayMessage === error.userMessage) {
        return error;
      }
      return new AppError(error.message, context, displayMessage, error);
    }

    if (error instanceof Error) {
      return new AppError(error.message, callerContext, userMsg, error);
    }

    let errorMessage: string;
    try {
      errorMessage = `Unknown error: ${objectStringify(error)}`;
    } catch {
      errorMessage = `Unknown error: ${String(error)}`;
    }

    return new AppError(errorMessage, callerContext, userMsg, error);
  }
}
