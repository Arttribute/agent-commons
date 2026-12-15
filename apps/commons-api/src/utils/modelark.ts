const DEFAULT_MODELARK_BASE_URL = 'https://ark.ap-southeast.bytepluses.com/api/v3';

export function modelArkApiKey() {
  return process.env.BYTEPLUS_ARK_API_KEY?.trim() || process.env.ARK_API_KEY?.trim();
}

export function modelArkBaseUrl() {
  return (process.env.BYTEPLUS_ARK_API_BASE_URL?.trim() || DEFAULT_MODELARK_BASE_URL).replace(/\/$/, '');
}
