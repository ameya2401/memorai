import { supabase } from './supabase';

export const checkProfileMigration = async (userId: string): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('websites')
      .select('id, primary_purpose, enrichment_status')
      .eq('user_id', userId)
      .limit(1);

    if (error) {
      if (error.message.includes('does not exist') || error.code === '42703') {
        return false;
      }
      return true;
    }

    return true;
  } catch {
    return false;
  }
};
