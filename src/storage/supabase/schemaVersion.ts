/** The version of Schola's tables this app needs: schola_status() in the newest migration says the same. */
export const SCHEMA_VERSION = 2;

export const OUTDATED_MESSAGE =
  'The Supabase project has an older version of Schola\'s tables. Run the update script for Schola\'s tables ' +
  '(supabase/updates) as described in the Supabase setup guide, Part 11. Nothing you have entered is lost.';
