// supabaseClient.js
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const supabaseUrl = 'https://tkabntfjgycwbswushly.supabase.co';
const supabaseAnonKey = 'sb_publishable__RZlqMi8nYsgFbmNkhAgQw_PF953YXI';

export const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
    }
});