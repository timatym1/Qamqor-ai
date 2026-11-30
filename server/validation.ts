import {
  isAllowedStatusTransition,
  PROBLEM_CATEGORIES,
  PROBLEM_STATUSES,
  type ProblemCategory,
  type ProblemStatus,
} from '../src/shared/types.ts';
import {serverConfig} from './config.ts';

const EARTH_RADIUS_METERS = 6_371_000;

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

export function isValidCategory(value: unknown): value is ProblemCategory {
  return (
    typeof value === 'string' &&
    (PROBLEM_CATEGORIES as readonly string[]).includes(value)
  );
}

export function isValidStatus(value: unknown): value is ProblemStatus {
  return (
    typeof value === 'string' &&
    (PROBLEM_STATUSES as readonly string[]).includes(value)
  );
}

export function sanitizePlainText(raw: unknown): string {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw.replace(/\0/g, '').trim();
}

export interface ValidatedCreateProblem {
  title: string;
  description: string;
  category: ProblemCategory;
  latitude: number;
  longitude: number;
  userReference: string | null;
}

export function validateCreateProblemInput(
  body: Record<string, unknown>,
): {data?: ValidatedCreateProblem; error?: string} {
  const title = sanitizePlainText(body.title);
  const description = sanitizePlainText(body.description);
  const category = body.category;
  const latitude = Number(body.latitude);
  const longitude = Number(body.longitude);
  const rawUserRef = sanitizePlainText(body.user_reference);

  if (title.length < 5 || title.length > 100) {
    return {error: 'Заголовок должен содержать от 5 до 100 символов.'};
  }
  if (description.length < 10 || description.length > 1000) {
    return {error: 'Описание должно содержать от 10 до 1000 символов.'};
  }
  if (!isValidCategory(category)) {
    return {error: 'Указана недопустимая категория проблемы.'};
  }
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return {error: 'Указаны некорректные географические координаты.'};
  }

  const distance = haversineDistanceMeters(
    latitude,
    longitude,
    serverConfig.campus.centerLat,
    serverConfig.campus.centerLng,
  );
  if (distance > serverConfig.campus.radiusMeters) {
    return {
      error: `Координаты находятся за пределами территории кампуса (${serverConfig.campus.radiusMeters} м).`,
    };
  }

  if (rawUserRef.length > 80) {
    return {error: 'Идентификатор пользователя не должен превышать 80 символов.'};
  }

  return {
    data: {
      title,
      description,
      category,
      latitude,
      longitude,
      userReference: rawUserRef.length > 0 ? rawUserRef : null,
    },
  };
}

export interface ValidatedAdminPatch {
  title?: string;
  description?: string;
  category?: ProblemCategory;
  status?: ProblemStatus;
  is_hidden?: boolean;
}

export function validateAdminPatchInput(
  body: Record<string, unknown>,
  currentStatus: ProblemStatus,
): {data?: ValidatedAdminPatch; error?: string} {
  const patch: ValidatedAdminPatch = {};

  if (body.title !== undefined) {
    const title = sanitizePlainText(body.title);
    if (title.length < 5 || title.length > 100) {
      return {error: 'Заголовок должен содержать от 5 до 100 символов.'};
    }
    patch.title = title;
  }

  if (body.description !== undefined) {
    const description = sanitizePlainText(body.description);
    if (description.length < 10 || description.length > 1000) {
      return {error: 'Описание должно содержать от 10 до 1000 символов.'};
    }
    patch.description = description;
  }

  if (body.category !== undefined) {
    if (!isValidCategory(body.category)) {
      return {error: 'Недопустимая категория проблемы.'};
    }
    patch.category = body.category;
  }

  if (body.status !== undefined) {
    if (!isValidStatus(body.status)) {
      return {error: 'Недопустимый статус проблемы.'};
    }
    if (!isAllowedStatusTransition(currentStatus, body.status)) {
      return {
        error: `Переход статуса из «${currentStatus}» в «${body.status}» запрещён.`,
      };
    }
    patch.status = body.status;
  }

  if (body.is_hidden !== undefined) {
    if (typeof body.is_hidden !== 'boolean') {
      return {error: 'Поле is_hidden должно быть логическим значением.'};
    }
    patch.is_hidden = body.is_hidden;
  }

  if (Object.keys(patch).length === 0) {
    return {error: 'Не переданы поля для обновления.'};
  }

  return {data: patch};
}

export interface DetectedImageType {
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  ext: '.jpg' | '.png' | '.webp';
}

export function detectImageTypeFromBuffer(buffer: Buffer): DetectedImageType | null {
  if (buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return {mime: 'image/jpeg', ext: '.jpg'};
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return {mime: 'image/png', ext: '.png'};
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return {mime: 'image/webp', ext: '.webp'};
  }

  return null;
}
