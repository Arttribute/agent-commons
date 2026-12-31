import { BadRequestException } from '@nestjs/common';
import { cameraColor } from './meeting-camera';

export function meetingPreferences(value: unknown) {
  const invalid = () => new BadRequestException('Choose meeting preferences without a link, key or consent.');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  const { inviteOnCreate, showAvatar, mode, voice, role, background, accent, followUps, motion, library, ...other } = value as Record<string, unknown>;
  if ((library !== undefined && typeof library !== 'boolean') ||
      (motion !== undefined && typeof motion !== 'boolean') ||
      (followUps !== undefined && typeof followUps !== 'boolean') || Object.keys(other).length || typeof showAvatar !== 'boolean' || typeof inviteOnCreate !== 'boolean' ||
      !cameraColor(background) || (accent !== undefined && !cameraColor(accent)) ||
      (mode !== 'listen' && mode !== 'chat' && mode !== 'voice') ||
      (voice !== 'marin' && voice !== 'cedar') ||
      (role !== 'questions' && role !== 'recap' && role !== 'facilitator')) throw invalid();
  return { inviteOnCreate, showAvatar, mode, voice, role, background, ...(library === true && { library }), ...(motion === true && showAvatar && { motion }), ...(followUps === true && { followUps }), ...(accent && { accent }) };
}

// The owner supplies an exact UTC instant. Recall reserves a scheduled bot
// only when given more than ten minutes' notice.
export function scheduledTime(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) return;
  const date = new Date(value);
  if (date.getTime() > Date.now() + 600_000 &&
      date.toISOString() === (value.includes('.') ? value : value.replace('Z', '.000Z'))) return date.toISOString();
}

export function calendarStart(value: unknown) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? scheduledTime(new Date(ms).toISOString()) : undefined;
}
