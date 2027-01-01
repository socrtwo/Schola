/** The part that only works inside Supabase (Deno). Everything else is in schoolMail.ts, which the tests run as well. */
import { createClient } from '@supabase/supabase-js';
import nodemailer from 'nodemailer';
import { projectKey } from './keys';
import { schoolMail } from './schoolMail';
import { accountFrom, type Nodemailer } from './smtp';

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response>): void };
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void } | undefined;

const env = (name: string) => Deno.env.get(name);

Deno.serve(schoolMail({
  url: env('SUPABASE_URL') ?? '',
  publicKey: projectKey(env, 'SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'),
  secretKey: projectKey(env, 'SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'),
  account: accountFrom(env),
  nodemailer: nodemailer as unknown as Nodemailer,
  client: (key, authorization) => createClient(env('SUPABASE_URL') ?? '', key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(authorization ? { global: { headers: { Authorization: authorization } } } : {}),
  }),
  background: work => { if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work); },
}));
