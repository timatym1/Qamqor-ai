import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import {serverConfig} from './config.ts';
import {detectImageTypeFromBuffer} from './validation.ts';

export const uploadPhotoMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: serverConfig.maxUploadMb * 1024 * 1024,
    files: 1,
  },
});

export function saveValidatedPhoto(file?: Express.Multer.File): {
  photoUrl?: string;
  error?: string;
} {
  if (!file) {
    return {};
  }

  const detected = detectImageTypeFromBuffer(file.buffer);
  if (!detected) {
    return {
      error: 'Недопустимый формат изображения. Разрешены только JPG, PNG или WebP.',
    };
  }

  const baseDir = path.resolve(serverConfig.uploadDir);
  if (!fs.existsSync(baseDir)) {
    fs.mkdirSync(baseDir, {recursive: true});
  }

  const filename = `${crypto.randomUUID()}${detected.ext}`;
  const resolvedPath = path.resolve(baseDir, filename);

  if (!resolvedPath.startsWith(baseDir + path.sep)) {
    return {error: 'Некорректный путь сохранения файла.'};
  }

  fs.writeFileSync(resolvedPath, file.buffer);
  return {photoUrl: `/uploads/${filename}`};
}

export function deleteUploadedPhoto(photoUrl: string | null): void {
  if (!photoUrl || !photoUrl.startsWith('/uploads/')) {
    return;
  }

  const filename = path.basename(photoUrl);
  const baseDir = path.resolve(serverConfig.uploadDir);
  const resolvedPath = path.resolve(baseDir, filename);

  if (!resolvedPath.startsWith(baseDir + path.sep)) {
    return;
  }

  if (fs.existsSync(resolvedPath)) {
    fs.unlinkSync(resolvedPath);
  }
}
