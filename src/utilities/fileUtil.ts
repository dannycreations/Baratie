import { errorHandler } from '../app/container';
import { AppError } from '../core/ErrorHandler';

export async function readFile(file: Readonly<File>, readMethod: 'readAsText', context: string): Promise<string>;
export async function readFile(file: Readonly<File>, readMethod: 'readAsArrayBuffer', context: string): Promise<ArrayBuffer>;
export async function readFile(file: Readonly<File>, readMethod: 'readAsText' | 'readAsArrayBuffer', context: string): Promise<string | ArrayBuffer> {
  try {
    return readMethod === 'readAsText' ? await file.text() : await file.arrayBuffer();
  } catch (error) {
    throw new AppError(
      `File read error (${readMethod}): ${error instanceof Error ? error.message : String(error)}`,
      context,
      `Failed to read the file '${file.name}'.`,
      error,
    );
  }
}

export const sanitizeFileName = (name: string, fallbackName = 'file'): string => {
  const MAX_BASENAME_LENGTH = 200;
  const trimmedName = name.trim();

  if (!trimmedName) {
    return `${fallbackName}.dat`;
  }

  let sanitized = trimmedName.replace(/[^a-z0-9_.-]/gi, '_').replace(/_{2,}/g, '_');

  if (sanitized === '.' || sanitized === '..') {
    sanitized = `${fallbackName}.dat`;
  }

  const extensionIndex = sanitized.lastIndexOf('.');
  let baseName: string;
  let extension: string;

  if (extensionIndex <= 0) {
    baseName = sanitized;
    extension = '';
  } else {
    baseName = sanitized.substring(0, extensionIndex);
    extension = sanitized.substring(extensionIndex);
  }

  if (!baseName) {
    baseName = fallbackName;
  }

  if (baseName.length > MAX_BASENAME_LENGTH) {
    baseName = baseName.substring(0, MAX_BASENAME_LENGTH).replace(/_$/, '');
  }

  return `${baseName.toLowerCase()}${extension.toLowerCase()}`;
};

export const triggerDownload = (data: string, fileName: string, mimeType = 'text/plain'): void => {
  errorHandler.attempt(
    () => {
      const blob = new Blob([data], { type: mimeType });

      const url = URL.createObjectURL(blob);
      const downloadLink = document.createElement('a');
      downloadLink.href = url;
      downloadLink.download = fileName;

      document.body.appendChild(downloadLink);
      downloadLink.click();
      document.body.removeChild(downloadLink);

      URL.revokeObjectURL(url);
    },
    'File Download Trigger',
    {
      genericMessage: `Failed to initiate the download for '${fileName}'. Please check your browser settings.`,
    },
  );
};
