import { BadRequestException } from '@nestjs/common';
import type { MediaModelDescriptor } from './media.types';
import { isSeedanceModel } from './seedance';

/** Fills in defaults and refuses anything the model does not offer. */
export function normalizeSettings(
  model: MediaModelDescriptor,
  provided: Record<string, unknown>,
) {
  const fields = model.settings;
  const allowed = new Set(fields.map((field) => field.key));
  const seedance = isSeedanceModel(model);
  // Earlier Seedance settings included controls some model versions ignore.
  const legacySeedanceKeys = ['fps', 'cameraFixed', 'generateAudio'];
  const unknown = Object.keys(provided).filter((key) => !allowed.has(key) && !(seedance && legacySeedanceKeys.includes(key)));
  if (unknown.length) throw new BadRequestException(`Unsupported setting(s): ${unknown.join(', ')}`);
  const output: Record<string, unknown> = {};
  for (const field of fields) {
    const value = provided[field.key] ?? field.default;
    if (value === undefined) continue;
    if (field.options?.length && !field.options.some((option) => option.value === String(value))) {
      throw new BadRequestException(`Invalid ${field.key} setting.`);
    }
    if (seedance && field.type === 'boolean') {
      if (value !== true && value !== false && value !== 'true' && value !== 'false') {
        throw new BadRequestException(`Invalid ${field.key} setting.`);
      }
      output[field.key] = value === true || value === 'true';
    } else {
      output[field.key] = value;
    }
  }
  return output;
}
