/** Only the function in Supabase has this library (npm:nodemailer); the app does not. */
declare module 'nodemailer' {
  const nodemailer: unknown;
  export default nodemailer;
}
