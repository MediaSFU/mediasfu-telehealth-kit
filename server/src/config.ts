import fs from 'node:fs';
import path from 'node:path';
import { signLanguageSetting, type SignLanguage } from './signLanguage.ts';

export interface Config {
  port: number;
  apiUserName: string;
  apiKey: string;
  roomsEndpoint: string;
  /** Where finished AI notes are fetched (GET, same API key). Defaults to <rooms endpoint>/notes. */
  notesEndpoint: string;
  region: string;
  scribeConfig: string;
  webhookUrl: string;
  webhookSecret: string;
  signingSecret: string;
  deskPasscode: string;
  clinicName: string;
  publicAppUrl: string;
  /** Extra browser origins allowed to call the API (e.g. a Flutter web build). Mobile apps need none. */
  extraOrigins: string[];
  dataFile: string;
  mock: boolean;
  signLanguage: SignLanguage | null;
}

/** Loads KEY=VALUE lines from a .env file into process.env without overriding real env vars. */
export function loadDotEnv(file = path.resolve(process.cwd(), '.env')) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const [, name, value] = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/) ?? [];
    if (name === undefined || value === undefined || process.env[name] !== undefined) continue;
    process.env[name] = value.replace(/^(['"])(.*)\1$/, '$2');
  }
}

const REGIONS = new Set(['asia', 'europe', 'us', 'general']);

export function readConfig(env: NodeJS.ProcessEnv = process.env): { config: Config; problems: string[] } {
  const mock = env.MEDIASFU_MOCK === '1';
  const config: Config = {
    port: Number(env.PORT || 8787),
    apiUserName: (env.MEDIASFU_API_USERNAME || '').trim(),
    apiKey: (env.MEDIASFU_API_KEY || '').trim(),
    roomsEndpoint: (env.MEDIASFU_ROOMS_ENDPOINT || 'https://mediasfu.com/v1/rooms/').trim(),
    notesEndpoint: (env.MEDIASFU_NOTES_ENDPOINT || '').trim(),
    region: (env.MEDIASFU_REGION || 'asia').trim().toLowerCase(),
    scribeConfig: (env.MEDIASFU_SCRIBE_CONFIG || '').trim(),
    webhookUrl: (env.MEDIASFU_WEBHOOK_URL || '').trim(),
    webhookSecret: (env.MEDIASFU_WEBHOOK_SECRET || '').trim(),
    signingSecret: (env.KIT_SIGNING_SECRET || '').trim(),
    deskPasscode: (env.CLINIC_DESK_PASSCODE || '').trim(),
    clinicName: (env.CLINIC_NAME || 'Example Clinic').trim(),
    publicAppUrl: (env.PUBLIC_APP_URL || 'http://localhost:5173').replace(/\/+$/, ''),
    extraOrigins: (env.KIT_EXTRA_ORIGINS || '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean),
    dataFile: path.resolve(env.DATA_FILE || './data/visits.json'),
    mock,
    signLanguage: null,
  };

  const problems: string[] = [];
  try {
    config.signLanguage = signLanguageSetting(env.SIGN_LANGUAGE);
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
  }

  if (!config.notesEndpoint) config.notesEndpoint = `${config.roomsEndpoint.replace(/\/+$/, '')}/notes`;

  if (config.signingSecret.length < 32) problems.push('KIT_SIGNING_SECRET must be at least 32 characters.');
  if (config.deskPasscode.length < 8) problems.push('CLINIC_DESK_PASSCODE must be at least 8 characters.');
  if (!REGIONS.has(config.region)) problems.push('MEDIASFU_REGION must be asia, europe, us or general.');
  if (!mock) {
    if (!config.apiUserName || config.apiKey.length !== 64) {
      problems.push('Set MEDIASFU_API_USERNAME and MEDIASFU_API_KEY (64 characters), or MEDIASFU_MOCK=1.');
    }
    if (!/^https:\/\//.test(config.roomsEndpoint)) problems.push('MEDIASFU_ROOMS_ENDPOINT must be an https URL.');
    if (!/^https:\/\//.test(config.notesEndpoint)) problems.push('MEDIASFU_NOTES_ENDPOINT must be an https URL.');
  }
  if (config.webhookUrl && !config.webhookSecret) problems.push('MEDIASFU_WEBHOOK_SECRET is required with MEDIASFU_WEBHOOK_URL.');
  return { config, problems };
}
